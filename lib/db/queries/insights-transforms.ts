import type { Insights, InsightsTitle, InsightsYear } from "@/lib/db/types";

import {
  mediaWatchRuntime,
  type MediaStatsRatingRow,
  type MediaStatsWatchRow,
} from "./stats-transforms";

const dayMs = 86_400_000;
const favouriteCount = 3;

type DatedRow = { row: MediaStatsWatchRow; ts: number };

export function buildInsights({
  watchRows,
  ratingRows,
  year,
  now = new Date(),
}: {
  watchRows: MediaStatsWatchRow[];
  ratingRows: MediaStatsRatingRow[];
  year?: number;
  now?: Date;
}): Insights {
  const datedRows = datedWatchRows(watchRows);
  const bulk = bulkMarkedRows(datedRows);
  const ratings = new Map<string, number>();
  for (const row of ratingRows) {
    if (row.personal_rating !== null) ratings.set(row.media_id, row.personal_rating);
  }

  const years = Array.from(new Set(datedRows.map(({ ts }) => new Date(ts).getUTCFullYear()))).sort(
    (a, b) => b - a,
  );
  const selected = year !== undefined && years.includes(year) ? year : years[0];

  return {
    years: years.map((item) => ({
      year: item,
      runtimeMinutes: totalMinutes(
        rowsInWindow(datedRows, { start: Date.UTC(item, 0, 1), end: Date.UTC(item + 1, 0, 1) }),
      ),
    })),
    year: selected === undefined ? null : buildYear(selected, datedRows, bulk, ratings, now),
    onThisDay: onThisDay(datedRows, bulk, ratings, now),
  };
}

function buildYear(
  year: number,
  datedRows: DatedRow[],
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
  const favourites = ratedTitles(rows, ratings).slice(0, favouriteCount);

  return {
    year,
    backdropPath: yearBackdrop(rows, favourites),
    runtimeMinutes: totalMinutes(rows),
    previousRuntimeMinutes: previousRows.length > 0 ? totalMinutes(previousRows) : null,
    favourites,
    companion: buildCompanion(rows, previousRows, bulk, ratings, {
      // Days of the year gone by: all of a past year, up to today for the current one.
      elapsedDays: (Math.min(window.end, now.getTime() + 1) - window.start) / dayMs,
    }),
  };
}

// The top favourite's artwork, else the next favourite's, else the latest watch that has any.
function yearBackdrop(rows: DatedRow[], favourites: InsightsTitle[]) {
  const newest = [...rows].sort((a, b) => b.ts - a.ts);
  const ids = [...favourites.map((title) => title.mediaId), ...newest.map(({ row }) => row.media_id)];
  for (const id of ids) {
    const path = newest.find(({ row }) => row.media_id === id)?.row.media_items?.backdrop_path;
    if (path) return path;
  }
  return null;
}

// Time figures count every watch together; day and month records leave out bulk-marked episodes.
function buildCompanion(
  rows: DatedRow[],
  previousRows: DatedRow[],
  bulk: Set<MediaStatsWatchRow>,
  ratings: Map<string, number>,
  { elapsedDays }: { elapsedDays: number },
): InsightsYear["companion"] {
  const together = rows.filter(({ row }) => row.with_companion);
  if (together.length === 0) return null;

  const previousTogether = previousRows.filter(({ row }) => row.with_companion);
  const hasPrevious = previousTogether.length > 0;
  const dated = together.filter(({ row }) => !bulk.has(row));
  const days = watchDays(dated);
  const runtimeMinutes = totalMinutes(together);
  const allMinutes = totalMinutes(rows);

  return {
    runtimeMinutes,
    previousRuntimeMinutes: hasPrevious ? totalMinutes(previousTogether) : null,
    days: days.length,
    elapsedDays: Math.ceil(elapsedDays),
    firstTitle: firstTitle(dated),
    previousDays: hasPrevious
      ? watchDays(previousTogether.filter(({ row }) => !bulk.has(row))).length
      : null,
    sharePercent: allMinutes > 0 ? Math.round((runtimeMinutes / allMinutes) * 100) : null,
    biggestMonth: biggestMonth(dated),
    longestStreak: longestStreak(days),
    topShow: topShow(together),
    longestMovie: longestMovie(together),
    oldestTitle: oldestTitle(together),
    tmdbGap: tmdbGap(together, ratings),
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

function titleOf(row: MediaStatsWatchRow) {
  return row.media_items?.title?.trim() || "Untitled";
}

function totalMinutes(rows: DatedRow[]) {
  return rows.reduce((total, { row }) => total + mediaWatchRuntime(row), 0);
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

function firstTitle(rows: DatedRow[]) {
  const [first] = [...rows].sort((a, b) => a.ts - b.ts);
  return first ? titleOf(first.row) : null;
}

function watchDays(rows: DatedRow[]) {
  return Array.from(new Set(rows.map(({ ts }) => Math.floor(ts / dayMs)))).sort((a, b) => a - b);
}

// Consecutive calendar days; a single day is not a streak.
function longestStreak(days: number[]) {
  let longest = 0;
  let current = 0;
  days.forEach((day, index) => {
    current = index > 0 && day === days[index - 1] + 1 ? current + 1 : 1;
    longest = Math.max(longest, current);
  });
  return longest > 1 ? longest : null;
}

// A later month wins a tie.
function biggestMonth(rows: DatedRow[]) {
  const months = new Array<number>(12).fill(0);
  for (const { row, ts } of rows) months[new Date(ts).getUTCMonth()] += mediaWatchRuntime(row);
  const most = Math.max(...months);
  return most > 0 ? { month: months.lastIndexOf(most), runtimeMinutes: most } : null;
}

function topShow(rows: DatedRow[]) {
  const shows = new Map<string, { title: string; runtimeMinutes: number }>();
  for (const { row } of rows) {
    if (row.media_items?.type !== "show") continue;
    const show = shows.get(row.media_id) ?? { title: titleOf(row), runtimeMinutes: 0 };
    show.runtimeMinutes += mediaWatchRuntime(row);
    shows.set(row.media_id, show);
  }
  const [best] = Array.from(shows.values()).sort((a, b) => b.runtimeMinutes - a.runtimeMinutes);
  return best && best.runtimeMinutes > 0 ? best : null;
}

function longestMovie(rows: DatedRow[]) {
  const [best] = rows
    .filter(({ row }) => row.media_items?.type !== "show")
    .map(({ row, ts }) => ({ title: titleOf(row), runtimeMinutes: mediaWatchRuntime(row), ts }))
    .sort((a, b) => b.runtimeMinutes - a.runtimeMinutes || b.ts - a.ts);
  return best && best.runtimeMinutes > 0
    ? { title: best.title, runtimeMinutes: best.runtimeMinutes }
    : null;
}

function oldestTitle(rows: DatedRow[]) {
  const [best] = rows
    .flatMap(({ row, ts }) => {
      const releaseYear = row.media_items?.release_year;
      return typeof releaseYear === "number" ? [{ title: titleOf(row), releaseYear, ts }] : [];
    })
    .sort((a, b) => a.releaseYear - b.releaseYear || b.ts - a.ts);
  return best ? { title: best.title, releaseYear: best.releaseYear } : null;
}

// The title where the user's rating is furthest from TMDB's, either way, by at least a point.
function tmdbGap(rows: DatedRow[], ratings: Map<string, number>) {
  const [best] = rows
    .flatMap(({ row, ts }) => {
      const rating = ratings.get(row.media_id);
      const tmdbRating = Number(row.media_items?.tmdb_vote_average ?? 0);
      if (rating === undefined || tmdbRating <= 0) return [];
      return [{ title: titleOf(row), rating, tmdbRating, gap: Math.abs(rating - tmdbRating), ts }];
    })
    .filter((item) => item.gap >= 1)
    .sort((a, b) => b.gap - a.gap || b.ts - a.ts);
  return best ? { title: best.title, rating: best.rating, tmdbRating: best.tmdbRating } : null;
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
