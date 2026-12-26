import "server-only";

import { requireUser } from "@/lib/auth/server";
import { throwDatabaseError } from "@/lib/db/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildCompanionMonth, companionMonthStart } from "./insights-transforms";
import {
  listMediaRatingAnalyticsRowsForUser,
  listMediaWatchActivityAnalyticsRowsForUser,
} from "./media";
import { listSeasonEpisodeCounts, watchedShowIds } from "./stats";
import {
  buildWatchingShows,
  type WatchingEpisodeRow,
  type WatchingShowRow,
} from "./watching-transforms";

const pageSize = 1000;
const idChunkSize = 100;

export async function getCompanionMonth(now: Date) {
  const user = await requireUser();
  const since = companionMonthStart(now).toISOString();
  const [recentRows, ratingRows] = await Promise.all([
    listMediaWatchActivityAnalyticsRowsForUser(user.id, "all", { since }),
    listMediaRatingAnalyticsRowsForUser(user.id, "all"),
  ]);

  // A season finished in these months may have been started earlier.
  const showIds = watchedShowIds(recentRows.filter((row) => row.with_companion));
  const [olderRows, seasonCounts] = await Promise.all([
    showIds.length > 0
      ? listMediaWatchActivityAnalyticsRowsForUser(user.id, "all", { before: since, mediaIds: showIds })
      : [],
    listSeasonEpisodeCounts(showIds),
  ]);

  return buildCompanionMonth({
    watchRows: [...olderRows, ...recentRows],
    seasonCounts,
    ratingRows,
    now,
  });
}

// Every followed show with an aired, unwatched episode. Archived shows only when asked for.
export async function listUpNextShows({ includeArchived }: { includeArchived: boolean }) {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const showRows: WatchingShowRow[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("user_media")
      .select("media_id, status, last_watched_at, media_items!inner(id, type, title, poster_path, backdrop_path)")
      .eq("user_id", user.id)
      .in("status", includeArchived ? ["watching", "stopped"] : ["watching"])
      .eq("media_items.type", "show")
      .order("media_id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throwDatabaseError("Failed to load shows up next.", error);
    }

    const page = (data ?? []) as unknown as WatchingShowRow[];
    showRows.push(...page);
    if (page.length < pageSize) break;
  }

  const episodeRows: WatchingEpisodeRow[] = [];
  const watchedEpisodeIds = new Set<string>();

  // Chunked so the id list stays within the request URL limit.
  for (let start = 0; start < showRows.length; start += idChunkSize) {
    const showIds = showRows.slice(start, start + idChunkSize).map((row) => row.media_id);
    const [episodes, watched] = await Promise.all([
      listEpisodes(showIds),
      listWatchedEpisodeIds(user.id, showIds),
    ]);
    episodeRows.push(...episodes);
    for (const id of watched) watchedEpisodeIds.add(id);
  }

  return buildWatchingShows({
    showRows,
    episodeRows,
    watchedEpisodeIds,
    today: new Date().toISOString().slice(0, 10),
  });
}

async function listEpisodes(showIds: string[]) {
  const supabase = await createSupabaseServerClient();
  const rows: WatchingEpisodeRow[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("episodes")
      .select("id, show_id, season_number, episode_number, title, air_date")
      .in("show_id", showIds)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throwDatabaseError("Failed to load episodes for shows in progress.", error);
    }

    const page = (data ?? []) as WatchingEpisodeRow[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function listWatchedEpisodeIds(userId: string, showIds: string[]) {
  const supabase = await createSupabaseServerClient();
  const ids = new Set<string>();

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("media_watch_activity")
      .select("id, episode_id")
      .eq("user_id", userId)
      .in("media_id", showIds)
      .not("episode_id", "is", null)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throwDatabaseError("Failed to load watched episodes for shows in progress.", error);
    }

    const page = (data ?? []) as Array<{ id: string; episode_id: string | null }>;
    for (const row of page) {
      if (row.episode_id) ids.add(row.episode_id);
    }
    if (page.length < pageSize) return ids;
  }
}
