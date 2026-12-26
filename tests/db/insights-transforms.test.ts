import { describe, expect, it } from "vitest";

import { buildInsights } from "@/lib/db/queries/insights-transforms";
import type { MediaStatsWatchRow } from "@/lib/db/queries/stats-transforms";

const now = new Date("2026-12-26T12:00:00Z");
let nextId = 0;

function movie(mediaId: string, watchedAt: string, withCompanion = true): MediaStatsWatchRow {
  return {
    id: String(nextId++),
    with_companion: withCompanion,
    media_id: mediaId,
    episode_id: null,
    watched_at: watchedAt,
    media_items: {
      id: mediaId,
      type: "movie",
      title: mediaId,
      runtime_minutes: 120,
      original_language: "en",
      primary_genre_name: "Drama",
      release_year: 2020,
    },
  };
}

function episode(showId: string, number: number, watchedAt: string): MediaStatsWatchRow {
  const row = movie(showId, watchedAt);
  return {
    ...row,
    episode_id: `${showId}-${number}`,
    media_items: { ...row.media_items!, type: "show" },
    episodes: { runtime_minutes: 60, season_number: 1 },
  };
}

function build(watchRows: MediaStatsWatchRow[], year?: number) {
  return buildInsights({
    watchRows,
    ratingRows: [
      { media_id: "good", personal_rating: 9 },
      { media_id: "fine", personal_rating: 6 },
    ],
    year,
    now,
  });
}

describe("buildInsights", () => {
  it("compares the current year with the same span and a past year with all of it", () => {
    const rows = [
      movie("a", "2024-12-30T00:00:00Z"),
      movie("b", "2025-03-01T00:00:00Z"),
      movie("c", "2025-12-30T00:00:00Z"),
      movie("d", "2026-03-01T00:00:00Z"),
    ];

    expect(build(rows).years).toEqual([
      { year: 2026, runtimeMinutes: 120 },
      { year: 2025, runtimeMinutes: 240 },
      { year: 2024, runtimeMinutes: 120 },
    ]);
    expect(build(rows).year).toMatchObject({ year: 2026, runtimeMinutes: 120, previousRuntimeMinutes: 120 });
    expect(build(rows, 2025).year).toMatchObject({ runtimeMinutes: 240, previousRuntimeMinutes: 120 });
    expect(build(rows, 2024).year?.previousRuntimeMinutes).toBeNull();
  });

  it("takes the year artwork from the top favourite, else the latest watch", () => {
    const rows = [movie("good", "2026-01-01T00:00:00Z"), movie("x", "2026-02-01T00:00:00Z")];
    rows[1].media_items!.backdrop_path = "/x.jpg";
    expect(build(rows).year?.backdropPath).toBe("/x.jpg");

    rows[0].media_items!.backdrop_path = "/good.jpg";
    expect(build(rows).year?.backdropPath).toBe("/good.jpg");
  });

  it("orders favourites by rating and leaves unrated titles out", () => {
    const rows = [movie("fine", "2026-05-01T00:00:00Z"), movie("good", "2026-01-01T00:00:00Z"), movie("x", "2026-02-01T00:00:00Z")];

    expect(build(rows).year?.favourites.map((title) => title.mediaId)).toEqual(["good", "fine"]);
  });

  it("builds the companion figures for the year", () => {
    const rows = [
      episode("show", 1, "2026-11-07T18:00:00Z"),
      episode("show", 2, "2026-11-08T18:00:00Z"),
      movie("good", "2026-11-09T21:00:00Z"),
      movie("solo", "2026-11-10T21:00:00Z", false),
      movie("before", "2025-02-01T20:00:00Z"),
    ];
    rows[2].media_items!.tmdb_vote_average = 6.5;

    expect(build(rows).year?.companion).toEqual({
      runtimeMinutes: 240,
      previousRuntimeMinutes: 120,
      days: 3,
      elapsedDays: 360,
      firstTitle: "show",
      previousDays: 1,
      sharePercent: 67,
      biggestMonth: { month: 10, runtimeMinutes: 240 },
      longestStreak: 3,
      topShow: { title: "show", runtimeMinutes: 120 },
      longestMovie: { title: "good", runtimeMinutes: 120 },
      oldestTitle: { title: "good", releaseYear: 2020 },
      tmdbGap: { title: "good", rating: 9, tmdbRating: 6.5 },
    });
  });

  it("counts bulk-marked episodes as time but not as days", () => {
    const rows = [
      episode("show", 1, "2026-11-07T18:00:00Z"),
      episode("show", 2, "2026-11-07T18:00:00Z"),
    ];

    expect(build(rows).year?.companion).toMatchObject({
      runtimeMinutes: 120,
      days: 0,
      biggestMonth: null,
      longestStreak: null,
    });
  });

  it("picks the best rated watch from this date in an earlier year", () => {
    const rows = [
      movie("fine", "2025-12-26T10:00:00Z"),
      movie("good", "2023-12-26T10:00:00Z", false),
      movie("good2", "2026-12-26T10:00:00Z"),
    ];

    expect(build(rows).onThisDay).toMatchObject({ mediaId: "good", year: 2023, withCompanion: false });
    expect(build([movie("a", "2025-12-25T10:00:00Z")]).onThisDay).toBeNull();
  });

  it("counts only the watches marked as with the companion", () => {
    const rows = [movie("a", "2026-03-01T20:00:00Z"), movie("a", "2026-04-01T20:00:00Z", false)];

    expect(build(rows).year).toMatchObject({
      runtimeMinutes: 240,
      companion: { runtimeMinutes: 120, days: 1 },
    });
  });
});
