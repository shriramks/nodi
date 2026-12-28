import type { LibraryMovie } from "@/lib/db/types";
import { formatRuntime } from "@/lib/media/format";

export type WishlistMetadataSortKey = "release_date" | "tmdb_rating" | "runtime";

/**
 * Mirrors the ordering in `list_media_library_movies_page`: missing values go last in both
 * directions, and by runtime shows follow movies because their runtime is one episode.
 */
export function compareByMetadata(
  a: LibraryMovie["movie"],
  b: LibraryMovie["movie"],
  key: WishlistMetadataSortKey,
  direction: "asc" | "desc",
) {
  if (key === "runtime") {
    const showsLast = Number(a.type === "show") - Number(b.type === "show");
    if (showsLast !== 0) return showsLast;
  }

  const left = sortValue(a, key);
  const right = sortValue(b, key);
  if (left === null || right === null) {
    return Number(left === null) - Number(right === null);
  }

  return direction === "asc" ? left - right : right - left;
}

/** The line under a Wishlist poster: TMDB rating and runtime, whichever are known. */
export function posterDetailLine(media: LibraryMovie["movie"]) {
  return [
    media.tmdb_vote_average ? `★ ${media.tmdb_vote_average.toFixed(1)}` : null,
    media.runtime_minutes ? formatRuntime(media.runtime_minutes) : null,
  ].filter(Boolean).join(" · ");
}

function sortValue(media: LibraryMovie["movie"], key: WishlistMetadataSortKey) {
  if (key === "release_date") {
    return media.release_date ? Date.parse(media.release_date) : null;
  }

  return (key === "tmdb_rating" ? media.tmdb_vote_average : media.runtime_minutes) || null;
}
