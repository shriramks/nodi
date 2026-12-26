import { watchPlaceLabels, type WatchPlace } from "@/lib/media/watch-context";

export type ListKey = `${"movie" | "show"}:${number}`;

export type ContextWatch = {
  key: ListKey;
  withCompanion: boolean;
  place: WatchPlace | null;
};

/** Which titles belong on each list: any one qualifying watch is enough. */
export function wantedListItems(watches: ContextWatch[], companion: string) {
  const wanted = new Map<string, Set<ListKey>>(
    [companion, ...Object.values(watchPlaceLabels)].map((name) => [name, new Set<ListKey>()]),
  );

  for (const watch of watches) {
    if (watch.withCompanion) wanted.get(companion)?.add(watch.key);
    if (watch.place) wanted.get(watchPlaceLabels[watch.place])?.add(watch.key);
  }

  return wanted;
}

/**
 * Titles Nodi has no watch for are never removed: it cannot know whether they belong.
 */
export function planListChanges(
  wanted: Set<ListKey>,
  onList: Set<ListKey>,
  watched: Set<ListKey>,
) {
  return {
    add: [...wanted].filter((key) => !onList.has(key)),
    remove: [...onList].filter((key) => watched.has(key) && !wanted.has(key)),
  };
}
