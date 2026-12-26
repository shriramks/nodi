import type { Insights, InsightsTitle, InsightsYear } from "@/lib/db/types";

import {
  mediaWatchRuntime,
  type MediaStatsRatingRow,
  type MediaStatsWatchRow,
} from "./stats-transforms";

const weekdayLabels = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayMs = 86_400_000;
const favouriteCount = 3;

type DatedRow = { row: MediaStatsWatchRow; ts: number };

export type SeasonEpisodeCount = { show_id: string; season_number: number; episode_count: number };

// A season counts as one title once every episode in it has been watched; `ts` is when the last
// episode was first watched.
type CompletedSeason = {
  showId: string;
  seasonNumber: number;
  title: string;
  startTs: number;
  ts: number;
  withCompanion: boolean;
  bulkMarked: boolean;
};

export function buildInsights({
  watchRows,
  seasonCounts,
  ratingRows,
  year,
  now = new Date(),
}: {
  watchRows: MediaStatsWatchRow[];
  seasonCounts: SeasonEpisodeCount[];
  ratingRows: MediaStatsRatingRow[];
  year?: number;
  now?: Date;
}): Insights {
  const datedRows = datedWatchRows(watchRows);
  const bulk = bulkMarkedRows(datedRows);
  const seasons = completedSeasons(datedRows, seasonCounts, bulk);
  const ratings = new Map<string, number>();
  for (const row of ratingRows) {
    if (row.personal_rating !== null) ratings.set(row.media_id, row.personal_rating);
  }

  const years = Array.from(new Set(datedRows.map(({ ts }) => new Date(ts).getUTCFullYear()))).sort(
    (a, b) => b - a,
  );
  const selected = year !== undefined && years.includes(year) ? year : years[0];

  return {
    years,
    year: selected === undefined ? null : buildYear(selected, datedRows, seasons, bulk, ratings, now),
    onThisDay: onThisDay(datedRows, bulk, ratings, now),
  };
}

function buildYear(
  year: number,
  datedRows: DatedRow[],
  seasons: CompletedSeason[],
  bulk: Set<MediaStatsWatchRow>,
  ratings: Map<string, number>,
  now: Date,
): InsightsYear {
  const window = { start: Date.UTC(year, 0, 1), end: Date.UTC(year + 1, 0, 1) };
  // The current year is compared with the same span of last year; a past year with the whole one.
  const isCurrent = year === now.getUTCFullYear();
  const previous = {
    start: Date.UTC(year - 1, 0, 1),
    end: isCurrent ? Date.UTC(year - 1, now.getUTCMonth(), now.getUTCDate() + 1) : window.start,
  };

  const rows = rowsInWindow(datedRows, window);
  const previousRows = rowsInWindow(datedRows, previous);
  const together = rows.filter(({ row }) => row.with_companion);
  const togetherSeasons = seasons.filter(
    (season) => season.withCompanion && season.ts >= window.start && season.ts < window.end,
  );

  return {
    year,
    isCurrent,
    runtimeMinutes: totalMinutes(rows),
    previousRuntimeMinutes: previousRows.length > 0 ? totalMinutes(previousRows) : null,
    favourites: ratedTitles(rows, ratings).slice(0, favouriteCount),
    companion:
      together.length === 0
        ? null
        : {
            titleCount: movieCount(together) + togetherSeasons.length,
            runtimeMinutes: totalMinutes(together),
            topWeekday: topWeekday(together),
            longestDay: longestDay(together.filter(({ row }) => !bulk.has(row))),
            fastestSeason: fastestSeason(togetherSeasons),
          },
  };
}

function datedWatchRows(rows: MediaStatsWatchRow[]): DatedRow[] {
  const dated: DatedRow[] = [];
  for (const row of rows) {
    const ts = Date.parse(row.watched_at);
    if (!Number.isNaN(ts)) dated.push({ row, ts });
  }
  return dated;
}

// Episodes of one show sharing a timestamp were marked in one go, so their date is not a sitting.
function bulkMarkedRows(rows: DatedRow[]) {
  const groups = new Map<string, MediaStatsWatchRow[]>();
  for (const { row, ts } of rows) {
    if (!row.episode_id) continue;
    const key = `${row.media_id}:${ts}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return new Set(Array.from(groups.values()).filter((group) => group.length > 1).flat());
}

function rowsInWindow(rows: DatedRow[], window: { start: number; end: number }) {
  return rows.filter(({ ts }) => ts >= window.start && ts < window.end);
}

function completedSeasons(
  rows: DatedRow[],
  seasonCounts: SeasonEpisodeCount[],
  bulk: Set<MediaStatsWatchRow>,
): CompletedSeason[] {
  const firstWatched = new Map<string, Map<string, DatedRow>>();
  const companionSeasons = new Set<string>();
  for (const dated of rows) {
    const { row, ts } = dated;
    const seasonNumber = row.episodes?.season_number;
    if (!row.episode_id || seasonNumber === undefined) continue;
    const key = `${row.media_id}:${seasonNumber}`;
    if (row.with_companion) companionSeasons.add(key);
    const episodes = firstWatched.get(key) ?? new Map<string, DatedRow>();
    const existing = episodes.get(row.episode_id);
    if (!existing || ts < existing.ts) episodes.set(row.episode_id, dated);
    firstWatched.set(key, episodes);
  }

  return seasonCounts.flatMap(({ show_id, season_number, episode_count }) => {
    const key = `${show_id}:${season_number}`;
    const episodes = firstWatched.get(key);
    if (!episodes || episodes.size < episode_count) return [];
    const watches = Array.from(episodes.values());
    return [
      {
        showId: show_id,
        seasonNumber: season_number,
        title: titleOf(watches[0].row),
        startTs: Math.min(...watches.map(({ ts }) => ts)),
        ts: Math.max(...watches.map(({ ts }) => ts)),
        withCompanion: companionSeasons.has(key),
        bulkMarked: watches.some(({ row }) => bulk.has(row)),
      },
    ];
  });
}

function titleOf(row: MediaStatsWatchRow) {
  return row.media_items?.title?.trim() || "Untitled";
}

function totalMinutes(rows: DatedRow[]) {
  return rows.reduce((total, { row }) => total + mediaWatchRuntime(row), 0);
}

function movieCount(rows: DatedRow[]) {
  return new Set(
    rows.filter(({ row }) => row.media_items?.type !== "show").map(({ row }) => row.media_id),
  ).size;
}

function toTitle({ row }: DatedRow, ratings: Map<string, number>): InsightsTitle {
  return {
    mediaId: row.media_id,
    type: row.media_items?.type === "show" ? "show" : "movie",
    title: titleOf(row),
    posterPath: row.media_items?.poster_path ?? null,
    rating: ratings.get(row.media_id) ?? null,
  };
}

// Highest rating first; ties go to the most recently watched title.
function ratedTitles(rows: DatedRow[], ratings: Map<string, number>) {
  const latest = new Map<string, DatedRow>();
  for (const dated of rows) {
    if (!ratings.has(dated.row.media_id)) continue;
    const existing = latest.get(dated.row.media_id);
    if (!existing || dated.ts > existing.ts) latest.set(dated.row.media_id, dated);
  }
  return Array.from(latest.values())
    .sort(
      (a, b) => (ratings.get(b.row.media_id) ?? 0) - (ratings.get(a.row.media_id) ?? 0) || b.ts - a.ts,
    )
    .map((dated) => toTitle(dated, ratings));
}

// Ranked by time watched; the earlier day of the week wins a tie.
function topWeekday(rows: DatedRow[]) {
  const minutes = new Array<number>(7).fill(0);
  for (const { row, ts } of rows) minutes[new Date(ts).getUTCDay()] += mediaWatchRuntime(row);
  const most = Math.max(...minutes);
  return most > 0 ? weekdayLabels[minutes.indexOf(most)] : null;
}

// A later day wins a tie.
function longestDay(rows: DatedRow[]) {
  const days = new Map<number, number>();
  for (const { row, ts } of rows) {
    const day = Math.floor(ts / dayMs) * dayMs;
    days.set(day, (days.get(day) ?? 0) + mediaWatchRuntime(row));
  }
  let best: { ts: number; runtimeMinutes: number } | null = null;
  for (const [ts, runtimeMinutes] of Array.from(days).sort((a, b) => a[0] - b[0])) {
    if (runtimeMinutes > 0 && (!best || runtimeMinutes >= best.runtimeMinutes)) {
      best = { ts, runtimeMinutes };
    }
  }
  return best && { date: new Date(best.ts).toISOString(), runtimeMinutes: best.runtimeMinutes };
}

// Calendar days from the first to the last episode, both counted. A later season wins a tie.
function fastestSeason(seasons: CompletedSeason[]) {
  const days = (season: CompletedSeason) =>
    Math.floor(season.ts / dayMs) - Math.floor(season.startTs / dayMs) + 1;
  const [best] = seasons
    .filter((season) => !season.bulkMarked && season.seasonNumber > 0)
    .sort((a, b) => days(a) - days(b) || b.ts - a.ts);
  return best ? { title: best.title, seasonNumber: best.seasonNumber, days: days(best) } : null;
}

// Watched on today's date in an earlier year: the highest rated, then the most recent.
function onThisDay(
  rows: DatedRow[],
  bulk: Set<MediaStatsWatchRow>,
  ratings: Map<string, number>,
  now: Date,
): Insights["onThisDay"] {
  const matches = rows.filter(({ row, ts }) => {
    const date = new Date(ts);
    return (
      !bulk.has(row) &&
      date.getUTCFullYear() < now.getUTCFullYear() &&
      date.getUTCMonth() === now.getUTCMonth() &&
      date.getUTCDate() === now.getUTCDate()
    );
  });
  const rating = ({ row }: DatedRow) => ratings.get(row.media_id) ?? -1;
  const [best] = matches.sort((a, b) => rating(b) - rating(a) || b.ts - a.ts);
  return best
    ? {
        ...toTitle(best, ratings),
        year: new Date(best.ts).getUTCFullYear(),
        withCompanion: best.row.with_companion,
      }
    : null;
}
