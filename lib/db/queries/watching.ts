import "server-only";

import { requireUser } from "@/lib/auth/server";
import { throwDatabaseError } from "@/lib/db/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildCompanionMonth, companionMediaIds, companionMonthStart } from "./insights-transforms";
import {
  listMediaRatingAnalyticsRowsForUser,
  listMediaTagAnalyticsRowsForUser,
  listMediaWatchActivityAnalyticsRowsForUser,
} from "./media";
import { getCompanionTagName, listSeasonEpisodeCounts, watchedShowIds } from "./stats";
import {
  buildWatchingShows,
  type WatchingEpisodeRow,
  type WatchingShowRow,
} from "./watching-transforms";

const pageSize = 1000;

// Loads only what Now Watching shows: the first `showLimit` shows and the last two months.
export async function getWatchingPageData(showLimit: number) {
  const [shows, companionMonth] = await Promise.all([
    listWatchingShows(showLimit),
    getCompanionMonth(new Date()),
  ]);

  return { shows, companionMonth };
}

async function getCompanionMonth(now: Date) {
  const user = await requireUser();
  const since = companionMonthStart(now).toISOString();
  const companionTag = getCompanionTagName();
  const [recentRows, tagRows, ratingRows] = await Promise.all([
    listMediaWatchActivityAnalyticsRowsForUser(user.id, "all", { since }),
    listMediaTagAnalyticsRowsForUser(user.id, "all"),
    listMediaRatingAnalyticsRowsForUser(user.id, "all"),
  ]);

  // A season finished in these months may have been started earlier.
  const companionIds = companionMediaIds(tagRows, companionTag);
  const showIds = watchedShowIds(recentRows).filter((id) => companionIds.has(id));
  const [olderRows, seasonCounts] = await Promise.all([
    showIds.length > 0
      ? listMediaWatchActivityAnalyticsRowsForUser(user.id, "all", { before: since, mediaIds: showIds })
      : [],
    listSeasonEpisodeCounts(showIds),
  ]);

  return buildCompanionMonth({
    watchRows: [...olderRows, ...recentRows],
    seasonCounts,
    tagRows,
    ratingRows,
    companionTag,
    now,
  });
}

async function listWatchingShows(limit: number) {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("user_media")
    .select("media_id, last_watched_at, media_items!inner(id, type, title, poster_path, backdrop_path)")
    .eq("user_id", user.id)
    .eq("status", "watching")
    .eq("media_items.type", "show")
    .order("last_watched_at", { ascending: false, nullsFirst: false })
    .limit(limit);

  if (error) {
    throwDatabaseError("Failed to load shows in progress.", error);
  }

  const showRows = (data ?? []) as unknown as WatchingShowRow[];
  if (showRows.length === 0) return [];

  const showIds = showRows.map((row) => row.media_id);
  const [episodeRows, watchedEpisodeIds] = await Promise.all([
    listEpisodes(showIds),
    listWatchedEpisodeIds(user.id, showIds),
  ]);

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
