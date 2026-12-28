export const watchPlaces = ["home", "theatre", "flight"] as const;

export type WatchPlace = (typeof watchPlaces)[number];

export function parseWatchPlace(value: string | null | undefined) {
  return watchPlaces.find((place) => place === value);
}

export type WatchContext = {
  withCompanion: boolean;
  place: WatchPlace | null;
};

/** What one card edits: the listed watches, or with `showId` every watch of that show. */
export type WatchContextTarget = WatchContext & { ids: string[]; showId?: string };

export const emptyWatchContext: WatchContext = { withCompanion: false, place: null };

export const watchPlaceLabels: Record<WatchPlace, string> = {
  home: "Home",
  theatre: "Theatre",
  flight: "Flight",
};

// Trakt lists that are not imported as tags: Nodi keeps this on each watch, or dropped it.
const unimportedListNames = [
  "home",
  "theatre",
  "flight",
  "prime video",
  "netflix",
  "jiohotstar",
  "stremio",
  "sonyliv",
  "kibu",
  "ghibli",
  "television-time-archive",
];

export function isUnimportedListName(name: string, companion: string) {
  const normalized = name.trim().toLowerCase();
  return normalized === companion.trim().toLowerCase() || unimportedListNames.includes(normalized);
}

export function toWatchContext(row: {
  with_companion: boolean;
  place: WatchPlace | null;
}): WatchContext {
  return { withCompanion: row.with_companion, place: row.place };
}

/** Sentence as [connector, value] pairs: "With Amele at Home", "On a Flight". */
export function watchContextParts(
  { withCompanion, place }: WatchContext,
  companion: string,
): Array<[string, string]> {
  const parts: Array<[string, string]> = [];

  if (withCompanion) parts.push(["With", companion]);

  if (place) {
    const connector = place === "flight" ? "on a" : "at";
    const capitalised = connector.charAt(0).toUpperCase() + connector.slice(1);
    parts.push([parts.length ? connector : capitalised, watchPlaceLabels[place]]);
  }

  return parts;
}
