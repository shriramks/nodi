import { describe, expect, it } from "vitest";

import {
  planListChanges,
  wantedListItems,
  type ListKey,
} from "../../lib/providers/trakt/context-list-plan";

describe("Trakt context lists", () => {
  it("lists a title when any watch qualifies", () => {
    const wanted = wantedListItems(
      [
        { key: "movie:1", withCompanion: true, place: "theatre" },
        { key: "movie:1", withCompanion: false, place: "home" },
      ],
      "Amele",
    );

    expect([...wanted.get("Amele")!]).toEqual(["movie:1"]);
    expect([...wanted.get("Theatre")!]).toEqual(["movie:1"]);
    expect([...wanted.get("Home")!]).toEqual(["movie:1"]);
    expect([...wanted.get("Flight")!]).toEqual([]);
  });

  it("never removes titles Nodi has no watch for", () => {
    const keys = (...values: ListKey[]) => new Set(values);

    expect(
      planListChanges(keys("movie:1", "show:2"), keys("movie:1", "movie:3", "movie:4"), keys("movie:1", "movie:3")),
    ).toEqual({ add: ["show:2"], remove: ["movie:3"] });
  });
});
