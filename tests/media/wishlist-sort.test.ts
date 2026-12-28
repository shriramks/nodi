import { describe, expect, it } from "vitest";

import { compareByMetadata, posterDetailLine } from "@/lib/media/wishlist-sort";

const movie = { id: "a", title: "A", poster_path: null, type: "movie" as const };
const long = { ...movie, id: "long", runtime_minutes: 170 };
const short = { ...movie, id: "short", runtime_minutes: 90 };
const unknown = { ...movie, id: "unknown", runtime_minutes: null };
const show = { ...movie, id: "show", type: "show" as const, runtime_minutes: 50 };

describe("compareByMetadata", () => {
  it.each([
    ["asc", ["short", "long", "unknown", "show"]],
    ["desc", ["long", "short", "unknown", "show"]],
  ] as const)("keeps unknown runtimes and then shows last, %s", (direction, expected) => {
    const sorted = [show, unknown, long, short].sort((a, b) => compareByMetadata(a, b, "runtime", direction));

    expect(sorted.map((item) => item.id)).toEqual(expected);
  });
});

describe("posterDetailLine", () => {
  it("shows whichever of rating and runtime is known", () => {
    expect(posterDetailLine({ ...movie, tmdb_vote_average: 8, runtime_minutes: 106 })).toBe("★ 8.0 · 1h 46m");
    expect(posterDetailLine({ ...movie, runtime_minutes: 50 })).toBe("50m");
    expect(posterDetailLine(movie)).toBe("");
  });
});
