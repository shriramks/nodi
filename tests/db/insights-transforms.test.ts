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
    seasonCounts: [{ show_id: "show", season_number: 1, episode_count: 2 }],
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

    expect(build(rows).years).toEqual([2026, 2025, 2024]);
    expect(build(rows).year).toMatchObject({ year: 2026, runtimeMinutes: 120, previousRuntimeMinutes: 120 });
    expect(build(rows, 2025).year).toMatchObject({ runtimeMinutes: 240, previousRuntimeMinutes: 120 });
    expect(build(rows, 2024).year?.previousRuntimeMinutes).toBeNull();
  });

  it("orders favourites by rating and leaves unrated titles out", () => {
    const rows = [movie("fine", "2026-05-01T00:00:00Z"), movie("good", "2026-01-01T00:00:00Z"), movie("x", "2026-02-01T00:00:00Z")];

    expect(build(rows).year?.favourites.map((title) => title.mediaId)).toEqual(["good", "fine"]);
  });

  it("finds the longest day, top weekday and fastest season together", () => {
    const rows = [
      episode("show", 1, "2026-11-07T18:00:00Z"),
      episode("show", 2, "2026-11-09T18:00:00Z"),
      movie("a", "2026-11-09T21:00:00Z"),
      movie("solo", "2026-11-10T21:00:00Z", false),
    ];

    expect(build(rows).year?.companion).toEqual({
      titleCount: 2,
      runtimeMinutes: 240,
      topWeekday: "Monday",
      longestDay: { date: "2026-11-09T00:00:00.000Z", runtimeMinutes: 180 },
      fastestSeason: { title: "show", seasonNumber: 1, days: 3 },
    });
  });

  it("ignores episodes marked in one go for days and seasons", () => {
    const rows = [
      episode("show", 1, "2026-11-07T18:00:00Z"),
      episode("show", 2, "2026-11-07T18:00:00Z"),
    ];

    expect(build(rows).year?.companion).toMatchObject({
      titleCount: 1,
      longestDay: null,
      fastestSeason: null,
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

  it("counts a completed season as one title and ignores partial seasons", () => {
    const partial = { ...episode("show", 3, "2026-06-01T20:00:00Z"), episodes: { runtime_minutes: 60, season_number: 2 } };
    const insights = buildInsights({
      watchRows: [episode("show", 1, "2026-05-01T20:00:00Z"), episode("show", 2, "2026-05-02T20:00:00Z"), partial],
      seasonCounts: [
        { show_id: "show", season_number: 1, episode_count: 2 },
        { show_id: "show", season_number: 2, episode_count: 2 },
      ],
      ratingRows: [],
      now,
    });

    expect(insights.year?.companion).toMatchObject({ titleCount: 1, runtimeMinutes: 180 });
  });

  it("counts only the watches marked as with the companion", () => {
    const rows = [movie("a", "2026-03-01T20:00:00Z"), movie("a", "2026-04-01T20:00:00Z", false)];

    expect(build(rows).year).toMatchObject({
      runtimeMinutes: 240,
      companion: { titleCount: 1, runtimeMinutes: 120 },
    });
  });
});
