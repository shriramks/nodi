import { describe, expect, it } from "vitest";

import { buildWatchingShows } from "@/lib/db/queries/watching-transforms";

const show = (id: string, lastWatchedAt: string | null, status = "watching") => ({
  media_id: id,
  status,
  last_watched_at: lastWatchedAt,
  media_items: { id, title: id, poster_path: null, backdrop_path: null },
});

const episode = (id: string, showId: string, season: number, number: number, airDate: string | null) => ({
  id,
  show_id: showId,
  season_number: season,
  episode_number: number,
  title: id,
  air_date: airDate,
});

describe("buildWatchingShows", () => {
  it("picks the first unwatched aired episode and counts progress", () => {
    const [result] = buildWatchingShows({
      showRows: [show("a", "2026-09-30T00:00:00Z")],
      episodeRows: [
        episode("e3", "a", 1, 3, "2026-01-03"),
        episode("e1", "a", 1, 1, "2026-01-01"),
        episode("e2", "a", 1, 2, "2026-01-02"),
      ],
      watchedEpisodeIds: new Set(["e1"]),
      today: "2026-10-02",
    });

    expect(result.nextEpisode?.id).toBe("e2");
    expect(result.watchedEpisodeCount).toBe(1);
    expect(result.totalEpisodeCount).toBe(3);
    expect(result.remainingEpisodeCount).toBe(2);
  });

  it("ignores specials for the next episode and progress", () => {
    const [result] = buildWatchingShows({
      showRows: [show("a", null)],
      episodeRows: [episode("sp1", "a", 0, 1, "2026-01-01"), episode("e1", "a", 1, 1, "2026-01-02")],
      watchedEpisodeIds: new Set(),
      today: "2026-10-02",
    });

    expect(result.nextEpisode?.id).toBe("e1");
    expect(result.totalEpisodeCount).toBe(1);
  });

  it("leaves out a show whose only unwatched episode has not aired", () => {
    const result = buildWatchingShows({
      showRows: [show("a", null)],
      episodeRows: [episode("e1", "a", 1, 1, "2026-01-01"), episode("e2", "a", 1, 2, "2026-12-01")],
      watchedEpisodeIds: new Set(["e1"]),
      today: "2026-10-02",
    });

    expect(result).toEqual([]);
  });

  it("orders by the later of last watch and newest aired episode", () => {
    const result = buildWatchingShows({
      showRows: [
        show("old", "2026-01-01T00:00:00Z"),
        show("recent", "2026-09-01T00:00:00Z"),
        show("returned", "2025-01-01T00:00:00Z"),
      ],
      episodeRows: [
        episode("o", "old", 1, 1, "2025-01-01"),
        episode("r", "recent", 1, 1, "2025-01-01"),
        episode("n", "returned", 2, 1, "2026-10-01"),
      ],
      watchedEpisodeIds: new Set(),
      today: "2026-10-02",
    });

    expect(result.map((item) => item.id)).toEqual(["returned", "recent", "old"]);
  });

  it("treats an episode with no air date as not aired", () => {
    const result = buildWatchingShows({
      showRows: [show("a", null)],
      episodeRows: [episode("e1", "a", 1, 1, null)],
      watchedEpisodeIds: new Set(),
      today: "2026-10-02",
    });

    expect(result).toEqual([]);
  });

  it("marks archived shows", () => {
    const [result] = buildWatchingShows({
      showRows: [show("a", null, "stopped")],
      episodeRows: [episode("e1", "a", 1, 1, "2026-01-01")],
      watchedEpisodeIds: new Set(),
      today: "2026-10-02",
    });

    expect(result.isArchived).toBe(true);
  });
});
