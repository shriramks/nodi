import "server-only";

import { throwDatabaseError } from "@/lib/db/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildInsights, type SeasonEpisodeCount } from "./insights-transforms";
import { buildMediaLibraryStats, type MediaStatsWatchRow } from "./stats-transforms";
import { getMediaStatsInput } from "./media";
import type { MediaTypeFilter } from "@/lib/db/types";

const defaultCompanionTag = "amele";
const countPageSize = 1000;
const showIdChunkSize = 100;

export function getCompanionTagName() {
  return process.env.STAT_CO_WATCH_TAG?.trim() || defaultCompanionTag;
}

export async function getLibraryStats(
  type: MediaTypeFilter = "all",
  tagFilter?: string,
  yearFilter?: string,
) {
  const mediaStats = await getMediaStatsInput(type);

  return buildMediaLibraryStats(
    mediaStats.watchRows,
    mediaStats.tagRows,
    mediaStats.ratingRows,
    mediaStats.stateRows,
    type,
    tagFilter,
    yearFilter,
  );
}

// Episode totals per season, so a season can be judged complete without loading its episodes.
export async function listSeasonEpisodeCounts(showIds: string[]) {
  const supabase = await createSupabaseServerClient();
  const rows: SeasonEpisodeCount[] = [];

  for (let start = 0; start < showIds.length; start += showIdChunkSize) {
    const chunk = showIds.slice(start, start + showIdChunkSize);

    for (let offset = 0; ; offset += countPageSize) {
      const { data, error } = await supabase
        .from("show_season_episode_counts")
        .select("show_id, season_number, episode_count")
        .in("show_id", chunk)
        .order("show_id", { ascending: true })
        .order("season_number", { ascending: true })
        .range(offset, offset + countPageSize - 1);

      if (error) {
        throwDatabaseError("Failed to load season episode counts.", error);
      }

      const page = (data ?? []) as SeasonEpisodeCount[];
      rows.push(...page);
      if (page.length < countPageSize) break;
    }
  }

  return rows;
}

export function watchedShowIds(watchRows: MediaStatsWatchRow[]) {
  return Array.from(
    new Set(watchRows.filter((row) => row.media_items?.type === "show").map((row) => row.media_id)),
  );
}

// One analytics load feeds both the all-time totals and the companion insights.
export async function getInsightsPageData(type: MediaTypeFilter = "all") {
  const mediaStats = await getMediaStatsInput(type);
  const seasonCounts = await listSeasonEpisodeCounts(watchedShowIds(mediaStats.watchRows));

  return {
    stats: buildMediaLibraryStats(
      mediaStats.watchRows,
      mediaStats.tagRows,
      mediaStats.ratingRows,
      mediaStats.stateRows,
      type,
    ),
    insights: buildInsights({
      watchRows: mediaStats.watchRows,
      seasonCounts,
      tagRows: mediaStats.tagRows,
      ratingRows: mediaStats.ratingRows,
      companionTag: getCompanionTagName(),
    }),
  };
}
