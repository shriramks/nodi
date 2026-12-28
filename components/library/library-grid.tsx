"use client";

import { useState, useCallback, useMemo, useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpDown, Check, ChevronDown, ChevronRight, Clapperboard, CircleCheck, ListFilter, LoaderCircle, Search, X } from "lucide-react";
import { PosterCard } from "@/components/movie/poster-card";
import { BulkActionsBar } from "@/components/movie/bulk-actions-bar";
import { dropListSnapshot, readListSnapshot, saveListSnapshot } from "@/components/library/list-snapshot";
import { TmdbImagePrefetcher } from "@/components/media/tmdb-image-prefetcher";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import {
  PageHeader,
  SectionHeader,
  SheetSection,
  SheetSectionDivider,
  SheetSectionHeader,
  SheetScrollBleed,
} from "@/components/ui/section";
import { useWatchContext } from "@/components/watch/watch-context";
import type {
  LibraryMovie,
  LibraryStatsTimeBucket,
  MediaTypeFilter,
  Tag,
} from "@/lib/db/types";
import type { LibraryMoviePage } from "@/lib/db/queries";
import { watchPlaceLabels, watchPlaces, type WatchPlace } from "@/lib/media/watch-context";
import { compareByMetadata, posterDetailLine } from "@/lib/media/wishlist-sort";
import { tmdbImagePrefetchUrls } from "@/lib/providers/tmdb/images";

// ─── Sort / filter types ──────────────────────────────────────────────────────

type SortKey = "watched_date" | "added_date" | "rating" | "title" | "release_date" | "tmdb_rating" | "runtime";
type SortDir = "asc" | "desc";
type RatingOp = ">=" | ">" | "=" | "<" | "<=";
type TimeMode = "year" | "month";
type FilterSheetView = "main" | "date";

type GridSnapshot = {
  sort: { key: SortKey; dir: SortDir };
  page: LibraryMoviePage;
  search: { query: string; results: LibraryMovie[] | null } | null;
};

interface SortOption {
  key: SortKey;
  label: string;
  defaultDir: SortDir;
  dirLabel: (dir: SortDir) => string;
}

const WATCHED_SORT_OPTIONS: SortOption[] = [
  {
    key: "watched_date",
    label: "Recently watched",
    defaultDir: "desc",
    dirLabel: (d) => (d === "desc" ? "Latest first" : "Oldest first"),
  },
  {
    key: "rating",
    label: "Rating",
    defaultDir: "desc",
    dirLabel: (d) => (d === "desc" ? "High to low" : "Low to high"),
  },
  {
    key: "title",
    label: "Title",
    defaultDir: "asc",
    dirLabel: (d) => (d === "asc" ? "A → Z" : "Z → A"),
  },
];

const TO_WATCH_SORT_OPTIONS: SortOption[] = [
  {
    key: "added_date",
    label: "Recently added",
    defaultDir: "desc",
    dirLabel: (d) => (d === "desc" ? "Latest first" : "Oldest first"),
  },
  {
    key: "release_date",
    label: "Release date",
    defaultDir: "desc",
    dirLabel: (d) => (d === "desc" ? "Newest first" : "Oldest first"),
  },
  {
    key: "tmdb_rating",
    label: "TMDB rating",
    defaultDir: "desc",
    dirLabel: (d) => (d === "desc" ? "High to low" : "Low to high"),
  },
  {
    key: "runtime",
    label: "Runtime",
    defaultDir: "asc",
    dirLabel: (d) => (d === "asc" ? "Shortest first" : "Longest first"),
  },
  {
    key: "title",
    label: "Title",
    defaultDir: "asc",
    dirLabel: (d) => (d === "asc" ? "A → Z" : "Z → A"),
  },
];

const RATING_OPS: RatingOp[] = [">=", ">", "=", "<", "<="];
const OP_SYMBOL: Record<RatingOp, string> = {
  ">=": "≥",
  ">": ">",
  "=": "=",
  "<": "<",
  "<=": "≤",
};

// The most titles /api/library/items returns in one request.
const maxPageLimit = 100;

const LIBRARY_TYPE_OPTIONS: Array<{ type: MediaTypeFilter; label: string }> = [
  { type: "all", label: "All" },
  { type: "movie", label: "Movies" },
  { type: "show", label: "Shows" },
];

// ─── Component ────────────────────────────────────────────────────────────────

type Props = {
  initialPage: LibraryMoviePage;
  allTags?: Tag[];
  pageStatus?: "watched" | "to_watch";
  libraryType?: MediaTypeFilter;
  activeFilters?: MovieLibraryActiveFilters;
  filterOptions?: MovieLibraryFilterOptions;
  /** Wishlist only: the grid owns that page's header so Search can sit beside this. */
  headerAction?: ReactNode;
};

export type MovieLibraryActiveFilters = {
  genre?: string;
  language?: string;
  tags: string[];
  ratingOp: RatingOp;
  ratingVal: number | null;
  year?: string;
  month?: string;
  includeArchived?: boolean;
  withCompanion?: boolean;
  withoutCompanion?: boolean;
  place?: WatchPlace;
};

export type MovieLibraryFilterOptions = {
  genres: Array<{ key: string; label: string; count: number }>;
  languages: Array<{ key: string; label: string; count: number }>;
  years: LibraryStatsTimeBucket[];
  months: LibraryStatsTimeBucket[];
  companionCount: number;
  withoutCompanionCount: number;
  placeCounts: Record<WatchPlace, number>;
};

export function LibraryGrid({
  initialPage,
  allTags,
  pageStatus = "watched",
  libraryType = "all",
  activeFilters = emptyActiveFilters,
  filterOptions = emptyFilterOptions,
  headerAction,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isWatched = pageStatus === "watched";
  const { companion } = useWatchContext();
  const availableTags = allTags ?? [];
  const sortOptions = isWatched ? WATCHED_SORT_OPTIONS : TO_WATCH_SORT_OPTIONS;

  const sortStorageKey = `nodi:lib:sort:${pageStatus}`;
  const snapshotKey = `${pathname}?${searchParams.toString()}`;
  const [restored] = useState(() => readListSnapshot<GridSnapshot>(snapshotKey));
  const startPage = restored?.value.page ?? initialPage;

  const [sortState, setSortState] = useState(() => restored?.value.sort ?? initialSortState(sortOptions));
  const sortKey = sortState.key;
  const sortDir = sortState.dir;
  const [sortHydrated, setSortHydrated] = useState(false);

  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [draftSortState, setDraftSortState] = useState(() => initialSortState(sortOptions));
  const [typeSheetOpen, setTypeSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [filterSheetView, setFilterSheetView] = useState<FilterSheetView>("main");
  const [draftGenre, setDraftGenre] = useState<string | undefined>(activeFilters.genre);
  const [draftLanguage, setDraftLanguage] = useState<string | undefined>(activeFilters.language);
  const [draftTags, setDraftTags] = useState<Set<string>>(new Set(activeFilters.tags));
  const [draftRatingOp, setDraftRatingOp] = useState<RatingOp>(activeFilters.ratingOp);
  const [draftRatingVal, setDraftRatingVal] = useState<number | null>(activeFilters.ratingVal);
  const [draftTimeMode, setDraftTimeMode] = useState<TimeMode>(activeFilters.month ? "month" : "year");
  const [draftYear, setDraftYear] = useState<string | undefined>(activeFilters.year ?? yearFromMonth(activeFilters.month));
  const [draftMonth, setDraftMonth] = useState<string | undefined>(activeFilters.month);
  const [draftIncludeArchived, setDraftIncludeArchived] = useState(activeFilters.includeArchived ?? false);
  const [draftCompanion, setDraftCompanion] = useState(() => companionChoice(activeFilters));
  const [draftPlace, setDraftPlace] = useState<WatchPlace | undefined>(activeFilters.place);
  const [movies, setMovies] = useState(startPage.movies);
  const [totalCount, setTotalCount] = useState(startPage.totalCount);
  const [nextOffset, setNextOffset] = useState(startPage.nextOffset);
  const [hasMore, setHasMore] = useState(startPage.hasMore);
  // A restored list starts busy, so the next page is not requested before it has been refreshed.
  const [isLoadingPage, setIsLoadingPage] = useState(restored !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadedSortRef = useRef(restored?.value.sort ?? initialSortState(sortOptions));
  const loadingRequestRef = useRef<AbortController | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const storedSort = storedSortState(sortStorageKey, sortOptions);
      if (storedSort) {
        setSortState(storedSort);
      }
      setSortHydrated(true);
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [sortOptions, sortStorageKey]);

  // Persist sort state
  useEffect(() => {
    if (!sortHydrated) {
      return;
    }
    localStorage.setItem(sortStorageKey, JSON.stringify({ key: sortKey, dir: sortDir }));
  }, [sortHydrated, sortKey, sortDir, sortStorageKey]);

  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isSearchOpen, setIsSearchOpen] = useState(Boolean(restored?.value.search));
  const [searchQuery, setSearchQuery] = useState(restored?.value.search?.query ?? "");
  const [searchResults, setSearchResults] = useState<LibraryMovie[] | null>(restored?.value.search?.results ?? null);
  const [isSearchLoading, setIsSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRequestRef = useRef<AbortController | null>(null);

  // ─── Handlers ─────────────────────────────────────────────────────────────

  function openSortSheet() {
    setDraftSortState(sortState);
    setSortSheetOpen(true);
  }

  function handleSortSelect(key: SortKey) {
    if (key === draftSortState.key) {
      return;
    }

    const opt = sortOptions.find((o) => o.key === key)!;
    setDraftSortState({ key, dir: opt.defaultDir });
  }

  function applySort() {
    setSortState(draftSortState);
    setSortSheetOpen(false);
  }

  function applyLibraryType(nextType: MediaTypeFilter) {
    const params = new URLSearchParams(searchParams.toString());
    if (nextType === "all") {
      params.delete("type");
    } else {
      params.set("type", nextType);
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
    setTypeSheetOpen(false);
  }

  // `count` reloads that many titles from `offset`, over as many requests as the API needs.
  const loadPage = useCallback(async (offset: number, mode: "append" | "replace", count?: number) => {
    loadingRequestRef.current?.abort();
    const abortController = new AbortController();
    loadingRequestRef.current = abortController;
    setIsLoadingPage(true);
    setLoadError(null);

    try {
      const fetchPage = async (pageOffset: number, limit?: number) => {
        const params = new URLSearchParams({
          status: pageStatus,
          type: libraryType,
          offset: String(pageOffset),
          sortKey,
          sortDir,
        });
        if (limit) params.set("limit", String(limit));
        appendFilterParams(params, activeFilters);

        const response = await fetch(`/api/library/items?${params.toString()}`, {
          headers: {
            accept: "application/json",
          },
          signal: abortController.signal,
        });
        const payload = (await response.json()) as LibraryMoviePage | { error?: string };

        if (!response.ok) {
          throw new Error("error" in payload ? payload.error ?? "Failed to load movies." : "Failed to load movies.");
        }

        return payload as LibraryMoviePage;
      };

      let page = await fetchPage(offset, count ? Math.min(count, maxPageLimit) : undefined);
      while (count && page.movies.length < count && page.nextOffset !== null) {
        const next = await fetchPage(page.nextOffset, Math.min(count - page.movies.length, maxPageLimit));
        page = { ...next, movies: [...page.movies, ...next.movies] };
      }

      loadedSortRef.current = sortState;
      setMovies((current) => mode === "append" ? [...current, ...page.movies] : page.movies);
      setTotalCount(page.totalCount);
      setNextOffset(page.nextOffset);
      setHasMore(page.hasMore);
    } catch (error) {
      if (abortController.signal.aborted) {
        return;
      }

      setLoadError(error instanceof Error ? error.message : "Failed to load movies.");
    } finally {
      if (loadingRequestRef.current === abortController) {
        loadingRequestRef.current = null;
        setIsLoadingPage(false);
      }
    }
  }, [activeFilters, libraryType, pageStatus, sortDir, sortKey, sortState]);

  const loadNextPage = useCallback(async () => {
    if (!hasMore || nextOffset === null || isLoadingPage) {
      return;
    }

    await loadPage(nextOffset, "append");
  }, [hasMore, isLoadingPage, loadPage, nextOffset]);

  // Going back: put the scroll where it was, then reload the same titles to pick up any edits.
  useLayoutEffect(() => {
    if (!restored) return;

    const scroll = () => window.scrollTo({ top: restored.scrollY, behavior: "instant" });
    scroll();
    const frame = window.requestAnimationFrame(scroll);
    return () => window.cancelAnimationFrame(frame);
  }, [restored]);

  const refreshedRef = useRef(false);
  useEffect(() => {
    if (!restored || refreshedRef.current) return;

    refreshedRef.current = true;
    dropListSnapshot(snapshotKey);
    void loadPage(0, "replace", restored.value.page.movies.length);
  }, [loadPage, restored, snapshotKey]);

  function rememberPlace(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target as Element).closest("a[href]")) return;

    saveListSnapshot(snapshotKey, {
      sort: sortState,
      page: { movies, totalCount, nextOffset, hasMore },
      search: isSearchOpen ? { query: searchQuery, results: searchResults } : null,
    } satisfies GridSnapshot);
  }

  useEffect(() => {
    if (!sortHydrated || sameSort(loadedSortRef.current, sortState)) {
      return;
    }

    void loadPage(0, "replace");
  }, [loadPage, sortHydrated, sortState]);

  const runSearch = useCallback(async (query: string) => {
    searchRequestRef.current?.abort();
    const abortController = new AbortController();
    searchRequestRef.current = abortController;
    setIsSearchLoading(true);
    setSearchError(null);

    try {
      const params = new URLSearchParams({
        status: pageStatus,
        type: libraryType,
        offset: "0",
        limit: "100",
        sortKey,
        sortDir,
        q: query,
      });
      appendFilterParams(params, activeFilters);

      const response = await fetch(`/api/library/items?${params.toString()}`, {
        headers: { accept: "application/json" },
        signal: abortController.signal,
      });
      const payload = (await response.json()) as LibraryMoviePage | { error?: string };

      if (!response.ok) {
        throw new Error("error" in payload ? payload.error ?? "Search failed." : "Search failed.");
      }

      setSearchResults((payload as LibraryMoviePage).movies);
    } catch (error) {
      if (abortController.signal.aborted) {
        return;
      }

      setSearchError(error instanceof Error ? error.message : "Search failed.");
    } finally {
      if (searchRequestRef.current === abortController) {
        searchRequestRef.current = null;
        setIsSearchLoading(false);
      }
    }
  }, [activeFilters, libraryType, pageStatus, sortDir, sortKey]);

  useEffect(() => {
    const trimmed = searchQuery.trim();

    if (!isSearchOpen || !trimmed) {
      return;
    }

    const timeout = window.setTimeout(() => {
      void runSearch(trimmed);
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [isSearchOpen, runSearch, searchQuery]);

  function openSearch() {
    setIsSearchOpen(true);
  }

  function closeSearch() {
    searchRequestRef.current?.abort();
    setIsSearchOpen(false);
    setSearchQuery("");
    setSearchResults(null);
    setSearchError(null);
  }

  function handleSearchQueryChange(value: string) {
    setSearchQuery(value);
    if (!value.trim()) {
      searchRequestRef.current?.abort();
      setSearchResults(null);
      setSearchError(null);
    }
  }

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;

    if (!sentinel || !hasMore || isLoadingPage) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadNextPage();
        }
      },
      { rootMargin: "320px 0px" },
    );

    observer.observe(sentinel);

    return () => observer.disconnect();
  }, [hasMore, isLoadingPage, loadNextPage]);

  function toggleDraftTag(tagName: string) {
    setDraftTags((prev) => {
      const next = new Set(prev);
      if (next.has(tagName)) next.delete(tagName);
      else next.add(tagName);
      return next;
    });
  }

  function clearFilters() {
    router.push(pathname);
  }

  function removeActiveFilter(kind: FilterChipKind, value?: string) {
    const params = new URLSearchParams(searchParams.toString());

    if (kind === "tag") {
      params.delete("tag");
      for (const tag of activeFilters.tags.filter((tag) => tag !== value)) {
        params.append("tag", tag);
      }
    } else if (kind === "rating") {
      params.delete("ratingOp");
      params.delete("rating");
    } else if (kind === "archived") {
      params.delete("archived");
    } else if (kind === "date") {
      params.delete("year");
      params.delete("month");
    } else {
      params.delete(kind);
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function clearDraftFilters() {
    setDraftGenre(undefined);
    setDraftLanguage(undefined);
    setDraftTags(new Set());
    setDraftRatingOp(">=");
    setDraftRatingVal(null);
    setDraftTimeMode("year");
    setDraftYear(undefined);
    setDraftMonth(undefined);
    setDraftIncludeArchived(false);
    setDraftCompanion(undefined);
    setDraftPlace(undefined);
  }

  function clearDraftDateFilter() {
    setDraftTimeMode("year");
    setDraftYear(undefined);
    setDraftMonth(undefined);
  }

  function openFilterSheet() {
    setDraftGenre(activeFilters.genre);
    setDraftLanguage(activeFilters.language);
    setDraftTags(new Set(activeFilters.tags));
    setDraftRatingOp(activeFilters.ratingOp);
    setDraftRatingVal(activeFilters.ratingVal);
    setDraftTimeMode(activeFilters.month ? "month" : "year");
    setDraftYear(activeFilters.year ?? yearFromMonth(activeFilters.month));
    setDraftMonth(activeFilters.month);
    setDraftIncludeArchived(activeFilters.includeArchived ?? false);
    setDraftCompanion(companionChoice(activeFilters));
    setDraftPlace(activeFilters.place);
    setFilterSheetView("main");
    setFilterSheetOpen(true);
  }

  function applyFilters() {
    const params = new URLSearchParams(searchParams.toString());
    clearFilterParams(params);

    if (draftFilters.genre) params.set("genre", draftFilters.genre);
    if (draftFilters.language) params.set("language", draftFilters.language);
    for (const tag of draftFilters.tags) {
      params.append("tag", tag);
    }
    if (draftFilters.ratingVal !== null) {
      params.set("ratingOp", draftFilters.ratingOp);
      params.set("rating", String(draftFilters.ratingVal));
    }
    if (draftFilters.month) {
      params.set("month", draftFilters.month);
    } else if (draftFilters.year) {
      params.set("year", draftFilters.year);
    }
    if (draftFilters.includeArchived) params.set("archived", "show");
    const companionParam = companionChoice(draftFilters);
    if (companionParam) params.set("companion", companionParam);
    if (draftFilters.place) params.set("place", draftFilters.place);

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
    setFilterSheetOpen(false);
    setFilterSheetView("main");
  }

  const handleToggle = useCallback((movieId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(movieId)) next.delete(movieId);
      else next.add(movieId);
      return next;
    });
  }, []);

  function enterSelectMode() {
    setIsSelecting(true);
    setSelectedIds(new Set());
  }

  function exitSelectMode() {
    setIsSelecting(false);
    setSelectedIds(new Set());
  }

  // ─── Derived state ────────────────────────────────────────────────────────

  const activeFilterCount = countActiveFilters(activeFilters);
  const hasActiveFilter = activeFilterCount > 0;
  const defaultSortState = initialSortState(sortOptions);
  const sortPillActive = sortKey !== defaultSortState.key || sortDir !== defaultSortState.dir;
  const sortPillLabel = sortPillActive
    ? sortOptions.find((o) => o.key === sortKey)!.label
    : "Sort";
  const typePillActive = libraryType !== "all";
  const typePillLabel = libraryTypeLabel(libraryType);
  const filterPillLabel = hasActiveFilter ? summarizeFilters(activeFilters, companion) : "Filter";
  const draftFilters: MovieLibraryActiveFilters = {
    genre: draftGenre,
    language: draftLanguage,
    tags: [...draftTags],
    ratingOp: draftRatingOp,
    ratingVal: draftRatingVal,
    year: draftTimeMode === "year" ? draftYear : undefined,
    month: draftTimeMode === "month" ? draftMonth : undefined,
    includeArchived: draftIncludeArchived,
    withCompanion: draftCompanion === "with",
    withoutCompanion: draftCompanion === "without",
    place: draftPlace,
  };
  const hasDraftFilter = countActiveFilters(draftFilters) > 0;
  const selectedDraftSortOption = sortOptions.find((option) => option.key === draftSortState.key)!;
  const filterYearOptions = [...filterOptions.years].reverse();
  const selectedYearForMonths = draftYear
    ?? yearFromMonth(draftMonth)
    ?? filterOptions.years[filterOptions.years.length - 1]?.key;
  const visibleMonths = selectedYearForMonths
    ? filterOptions.months.filter((bucket) => bucket.key.startsWith(`${selectedYearForMonths}-`))
    : [];
  const draftDateLabel = draftTimeMode === "month"
    ? draftMonth
      ? monthLabel(draftMonth)
      : "All time"
    : draftYear
      ? `Year: ${draftYear}`
      : "All time";
  const activeFilterChips = activeFilterChipItems(activeFilters, companion);

  // ─── Search ───────────────────────────────────────────────────────────────

  const normalizedSearchQuery = useMemo(() => searchQuery.trim().toLowerCase(), [searchQuery]);
  const isSearching = isSearchOpen && normalizedSearchQuery.length > 0;

  // ─── Processed movies ─────────────────────────────────────────────────────

  const processed = useMemo(() => {
    if (isSearching) {
      // Already scoped, ranked, and sorted server-side by the RPC's p_search handling.
      return searchResults ?? [];
    }

    const compareBySort = (a: LibraryMovie, b: LibraryMovie) => {
      let cmp = 0;
      switch (sortKey) {
        case "watched_date": {
          const da = a.last_watched_at ? new Date(a.last_watched_at).getTime() : 0;
          const db = b.last_watched_at ? new Date(b.last_watched_at).getTime() : 0;
          cmp = da - db;
          break;
        }
        case "added_date": {
          const da = new Date(a.watchlisted_at ?? a.added_at).getTime();
          const db = new Date(b.watchlisted_at ?? b.added_at).getTime();
          cmp = da - db;
          break;
        }
        case "rating": {
          const ra = a.personal_rating ?? -1;
          const rb = b.personal_rating ?? -1;
          cmp = ra - rb;
          break;
        }
        case "title": {
          cmp = a.movie.title.localeCompare(b.movie.title);
          break;
        }
        case "release_date":
        case "tmdb_rating":
        case "runtime":
          return compareByMetadata(a.movie, b.movie, sortKey, sortDir);
      }
      return sortDir === "asc" ? cmp : -cmp;
    };

    return [...movies].sort(compareBySort);
  }, [movies, sortKey, sortDir, isSearching, searchResults]);
  const canBulkSelect = processed.every((item) => (item.movie.type ?? "movie") === "movie");

  // ─── Grouping ─────────────────────────────────────────────────────────────

  type Group = { label: string; items: LibraryMovie[] };

  const groups = useMemo((): Group[] | null => {
    if (isSearching) return null;
    if (!isWatched || sortKey === "title") return null;

    const map = new Map<string, LibraryMovie[]>();
    for (const um of processed) {
      let label: string;
      if (sortKey === "rating") {
        label = um.personal_rating !== null ? String(um.personal_rating) : "Unrated";
      } else {
        const dateStr = um.last_watched_at;
        label = dateStr
          ? new Date(dateStr).toLocaleString("en-US", { month: "long", year: "numeric" })
          : "Unknown";
      }
      const group = map.get(label) ?? [];
      group.push(um);
      map.set(label, group);
    }

    return [...map.entries()].map(([label, items]) => ({ label, items }));
  }, [processed, sortKey, isSearching, isWatched]);

  // ─── Render ───────────────────────────────────────────────────────────────

  const gridClass = "grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2";
  const posterPrefetchUrls = tmdbImagePrefetchUrls(
    processed.map(({ movie }) => ({
      path: movie.poster_path,
      role: "gridPoster",
    })),
    24,
  );

  return (
    <>
      <TmdbImagePrefetcher urls={posterPrefetchUrls} />
      {!isWatched && (
        <PageHeader
          title="Wishlist"
          action={(
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openSearch}
                aria-label="Search wishlist"
                disabled={isSelecting}
                className="inline-flex size-11 items-center justify-center rounded-full text-text-2 active:bg-tap-active active:text-foreground disabled:opacity-40"
              >
                <Search aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
              </button>
              {headerAction}
            </div>
          )}
        />
      )}
      <div className="space-y-3" onClickCapture={rememberPlace}>
        {/* Toolbar */}
        <div className="flex items-center justify-between gap-2">
          {isSelecting ? (
            <span className="text-[13px] text-text-2">
              {selectedIds.size > 0 ? `${selectedIds.size} selected` : "Tap to select"}
            </span>
          ) : isSearchOpen ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-surface-muted pl-3.5 pr-1">
                <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-text-muted" />
                <input
                  autoFocus={!searchQuery}
                  aria-label={`Search ${isWatched ? "library" : "wishlist"}`}
                  className="min-w-0 flex-1 appearance-none bg-transparent text-[16px] text-foreground outline-none placeholder:text-text-muted [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
                  onChange={(event) => handleSearchQueryChange(event.target.value)}
                  placeholder={`Search ${isWatched ? "library" : "wishlist"}`}
                  type="search"
                  value={searchQuery}
                />
                {isSearchLoading ? (
                  <LoaderCircle aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin text-text-muted" strokeWidth={2.2} />
                ) : null}
              </div>
              <button
                type="button"
                onClick={closeSearch}
                aria-label="Close search"
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-text-2 active:bg-tap-active active:text-foreground"
              >
                <X aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
              </button>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={() => setTypeSheetOpen(true)}
                className={[
                  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px]",
                  typePillActive
                    ? "border-accent/40 font-semibold text-accent"
                    : "border-border text-text-2",
                ].join(" ")}
              >
                <Clapperboard aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                {typePillLabel}
                <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0 opacity-45" strokeWidth={2.4} />
              </button>

              {isWatched && (
                <button
                  type="button"
                  onClick={openFilterSheet}
                  className={[
                    "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px]",
                    hasActiveFilter
                      ? "border-accent/40 font-semibold text-accent"
                      : "border-border text-text-2",
                  ].join(" ")}
                >
                  <ListFilter aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  {filterPillLabel}
                  {hasActiveFilter && (
                    <span className="size-1.5 rounded-full bg-accent" />
                  )}
                  <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0 opacity-45" strokeWidth={2.4} />
                </button>
              )}

              {isWatched && hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex size-11 items-center justify-center rounded-full text-text-2 active:bg-tap-active active:text-foreground"
                  aria-label="Reset filters"
                >
                  <X aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
                </button>
              )}

              <button
                type="button"
                onClick={openSortSheet}
                className={[
                  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px]",
                  sortPillActive
                    ? "border-accent/40 font-semibold text-accent"
                    : "border-border text-text-2",
                ].join(" ")}
              >
                <ArrowUpDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                {sortPillLabel}
                <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0 opacity-45" strokeWidth={2.4} />
              </button>
            </div>
          )}

          {isWatched && !isSelecting && !isSearchOpen && (
            <button
              type="button"
              onClick={openSearch}
              aria-label={`Search ${isWatched ? "library" : "wishlist"}`}
              title="Search"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border text-text-2 active:bg-tap-active active:text-foreground"
            >
              <Search aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </button>
          )}

          {(isWatched ? canBulkSelect && !isSearchOpen : isSelecting) && (
            <button
              type="button"
              onClick={isSelecting ? exitSelectMode : enterSelectMode}
              aria-label={isSelecting ? "Done selecting" : "Select items"}
              title={isSelecting ? "Done selecting" : "Select items"}
              className={[
                "inline-flex size-11 shrink-0 items-center justify-center rounded-full border",
                isSelecting
                  ? "border-accent/40 text-accent"
                  : "border-border text-text-2",
              ].join(" ")}
            >
              <CircleCheck aria-hidden="true" className="h-5 w-5" strokeWidth={2.1} />
            </button>
          )}
        </div>

        {isSearchOpen && searchError ? (
          <p className="px-1 text-[13px] text-danger">{searchError}</p>
        ) : null}

        {isWatched && hasActiveFilter && !isSelecting && !isSearchOpen && (
          <div className="flex flex-wrap gap-2">
            {activeFilterChips.map((chip) => (
              <button
                key={`${chip.kind}:${chip.value ?? chip.label}`}
                type="button"
                onClick={() => removeActiveFilter(chip.kind, chip.value)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-accent/10 px-3 text-[13px] font-medium text-accent active:bg-accent/15"
              >
                <span>{chip.label}</span>
                <X aria-hidden="true" className="h-3 w-3" strokeWidth={2.4} />
              </button>
            ))}
          </div>
        )}

        {/* Grid */}
        {processed.length === 0 ? (
          <section className="rounded-2xl border border-dashed border-border bg-surface p-4 text-[15px] leading-[1.4] text-text-2">
            {isSearching
              ? `No titles match "${searchQuery.trim()}".`
              : isWatched
                ? "No library items match the current filter."
                : "No queued titles yet. Search for a title to add it to your wishlist."}
          </section>
        ) : groups ? (
          <div className="space-y-1">
            {groups.map(({ label, items }) => (
              <section key={label}>
                <SectionHeader className="gap-3 px-1 font-semibold text-text-faint">
                  <span>{label}</span>
                  <div className="h-px flex-1 bg-divider" />
                </SectionHeader>
                <div className={gridClass}>
                  {items.map(({ movie }) => (
                    <PosterCard
                      key={movie.id}
                      movieId={movie.id}
                      title={movie.title}
                      posterPath={movie.poster_path}
                      href={libraryHref(movie)}
                      isSelectable={isSelecting}
                      isSelected={selectedIds.has(movie.id)}
                      onToggle={handleToggle}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <section className={isWatched ? gridClass : `${gridClass} gap-y-3`}>
            {processed.map(({ movie }) => (
              <div key={movie.id}>
                <PosterCard
                  movieId={movie.id}
                  title={movie.title}
                  posterPath={movie.poster_path}
                  href={libraryHref(movie)}
                  isSelectable={isSelecting}
                  isSelected={selectedIds.has(movie.id)}
                  onToggle={handleToggle}
                />
                {!isWatched && (
                  <p className="tabnum mt-1.5 truncate text-center text-[13px] text-text-2">
                    {posterDetailLine(movie)}
                  </p>
                )}
              </div>
            ))}
          </section>
        )}

        {!isSearchOpen && (hasMore || isLoadingPage || loadError) ? (
          <div className="flex flex-col items-center gap-2 py-3">
            <div ref={loadMoreSentinelRef} className="h-px w-full" aria-hidden="true" />
            {loadError ? (
              <p className="text-[13px] text-danger">{loadError}</p>
            ) : null}
            {hasMore ? (
              <button
                type="button"
                onClick={() => void loadNextPage()}
                disabled={isLoadingPage}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[13px] font-medium text-text-2 disabled:cursor-wait disabled:opacity-70"
              >
                {isLoadingPage ? (
                  <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
                ) : null}
                {isLoadingPage ? "Loading" : `Load more (${movies.length}/${totalCount})`}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {canBulkSelect && isSelecting && selectedIds.size > 0 && (
        <BulkActionsBar
          selectedIds={[...selectedIds]}
          initialTags={allTags}
          pageStatus={pageStatus}
          onDone={exitSelectMode}
        />
      )}

      {/* Sort sheet */}
      {sortSheetOpen && (
        <BottomSheet
          ariaLabel="Sort Movies"
          contentClassName="pt-3"
          onClose={() => setSortSheetOpen(false)}
        >
          <div className="flex items-center justify-between px-5 pb-3">
            <p className="text-[17px] font-semibold">Sort</p>
            <button
              type="button"
              onClick={applySort}
              className="min-h-11 text-[15px] font-semibold text-accent"
            >
              Done
            </button>
          </div>

          <div role="radiogroup" aria-label="Sort by">
            {sortOptions.map((opt, i) => {
              const isSelected = draftSortState.key === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSortSelect(opt.key)}
                  className="flex w-full items-center gap-3 px-5 py-3.5 text-left active:bg-tap-active"
                  style={{ borderTop: i === 0 ? "none" : "1px solid var(--divider)" }}
                >
                  <span
                    className={[
                      "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                      isSelected ? "border-accent bg-accent" : "border-border",
                    ].join(" ")}
                  >
                    {isSelected && <span className="size-2 rounded-full bg-black" />}
                  </span>

                  <span
                    className={[
                      "flex-1 text-[15px]",
                      isSelected ? "font-medium text-foreground" : "text-text-2",
                    ].join(" ")}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>

          <SheetSectionDivider className="mt-3" />

          <SheetSection className="pb-2 pt-4">
            <SheetSectionHeader>Direction</SheetSectionHeader>
            <div
              role="radiogroup"
              aria-label="Sort direction"
              className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1"
            >
              {(["asc", "desc"] as SortDir[]).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  role="radio"
                  aria-checked={draftSortState.dir === dir}
                  onClick={() => setDraftSortState((state) => ({ ...state, dir }))}
                  className={[
                    "min-h-10 rounded-lg px-2 text-[13px] font-semibold",
                    draftSortState.dir === dir ? "bg-accent/10 text-accent" : "text-text-2",
                  ].join(" ")}
                >
                  {selectedDraftSortOption.dirLabel(dir)}
                </button>
              ))}
            </div>
          </SheetSection>
          {!isWatched && canBulkSelect && processed.length > 0 && (
            <div className="px-5 pb-2">
              <button
                type="button"
                onClick={() => {
                  setSortSheetOpen(false);
                  enterSelectMode();
                }}
                className="flex h-11 w-full items-center justify-center rounded-xl border border-border text-[15px] font-medium text-text-2 active:bg-tap-active"
              >
                Select titles
              </button>
            </div>
          )}
          <div className="h-2" />
        </BottomSheet>
      )}

      {/* Type sheet */}
      {typeSheetOpen && (
        <BottomSheet
          ariaLabel="Filter by Library type"
          contentClassName="pt-3"
          onClose={() => setTypeSheetOpen(false)}
        >
          <div className="flex items-center justify-between px-5 pb-3">
            <p className="text-[17px] font-semibold">Library type</p>
            <button
              type="button"
              onClick={() => setTypeSheetOpen(false)}
              className="min-h-11 text-[15px] font-semibold text-accent"
            >
              Done
            </button>
          </div>

          <div role="radiogroup" aria-label="Library type">
            {LIBRARY_TYPE_OPTIONS.map((option, index) => {
              const isSelected = libraryType === option.type;

              return (
                <button
                  key={option.type}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => applyLibraryType(option.type)}
                  className="flex w-full items-center gap-3 px-5 py-3.5 text-left active:bg-tap-active"
                  style={{ borderTop: index === 0 ? "none" : "1px solid var(--divider)" }}
                >
                  <span
                    className={[
                      "flex size-5 shrink-0 items-center justify-center rounded-md border",
                      isSelected ? "border-accent bg-accent text-black" : "border-border text-transparent",
                    ].join(" ")}
                  >
                    <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  <span
                    className={[
                      "flex-1 text-[15px]",
                      isSelected ? "font-medium text-foreground" : "text-text-2",
                    ].join(" ")}
                  >
                    {option.label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="h-2" />
        </BottomSheet>
      )}

      {/* Filter sheet — watched page only */}
      {isWatched && filterSheetOpen && (
        <BottomSheet
          ariaLabel="Filter Movies"
          contentClassName="pt-3"
          dismissButtonLabel="Close filters"
          onClose={() => setFilterSheetOpen(false)}
        >
          {filterSheetView === "date" ? (
            <>
              <div className="flex items-center justify-between gap-3 px-5 pb-3">
                <button
                  type="button"
                  onClick={() => setFilterSheetView("main")}
                  className="inline-flex min-h-11 items-center gap-1 text-[15px] font-medium text-text-2 active:text-foreground"
                >
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
                  Back
                </button>
                <p className="text-[17px] font-semibold">Watched date</p>
                <button
                  type="button"
                  onClick={() => setFilterSheetView("main")}
                  className="min-h-11 text-[15px] font-semibold text-accent"
                >
                  Done
                </button>
              </div>

              <SheetSection className="pt-0">
                <SheetSectionHeader>Mode</SheetSectionHeader>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1">
                  {(["year", "month"] as TimeMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={draftTimeMode === mode}
                      onClick={() => setDraftTimeMode(mode)}
                      className={[
                        "min-h-10 rounded-lg text-[13px] font-semibold",
                        draftTimeMode === mode ? "bg-accent/10 text-accent" : "text-text-2",
                      ].join(" ")}
                    >
                      {mode === "year" ? "Year" : "Month"}
                    </button>
                  ))}
                </div>
              </SheetSection>

              {filterOptions.years.length > 0 && (
                <div className="px-5 pb-4">
                  {draftTimeMode === "year" ? (
                    <div className="grid gap-2">
                      {filterYearOptions.map((year) => (
                        <button
                          key={year.key}
                          type="button"
                          aria-pressed={draftYear === year.key}
                          onClick={() => {
                            setDraftYear((current) => current === year.key ? undefined : year.key);
                            setDraftMonth(undefined);
                          }}
                          className={[
                            "flex min-h-11 items-center justify-between rounded-xl border px-3 text-left",
                            draftYear === year.key
                              ? "border-accent/30 bg-accent/15 text-accent"
                              : "border-border text-text-2",
                          ].join(" ")}
                        >
                          <span className="text-[15px] font-semibold">{year.label}</span>
                          <span className="tabnum text-[13px] opacity-70">{year.count}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <SheetScrollBleed className="flex gap-2 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        {filterYearOptions.map((year) => (
                          <button
                            key={year.key}
                            type="button"
                            aria-pressed={selectedYearForMonths === year.key}
                            onClick={() => {
                              setDraftYear(year.key);
                              setDraftMonth(undefined);
                            }}
                            className={[
                              "min-h-9 shrink-0 rounded-full border px-3 text-[13px]",
                              selectedYearForMonths === year.key
                                ? "border-accent/30 bg-accent/15 font-semibold text-accent"
                                : "border-border text-text-2",
                            ].join(" ")}
                          >
                            {year.label}
                          </button>
                        ))}
                      </SheetScrollBleed>
                      <div className="grid grid-cols-3 gap-2">
                        {visibleMonths.map((month) => (
                          <button
                            key={month.key}
                            type="button"
                            aria-pressed={draftMonth === month.key}
                            onClick={() => {
                              setDraftMonth((current) => current === month.key ? undefined : month.key);
                              setDraftYear(yearFromMonth(month.key));
                            }}
                            className={[
                              "flex min-h-12 flex-col items-center justify-center rounded-xl border text-[13px]",
                              draftMonth === month.key
                                ? "border-accent/30 bg-accent/15 font-semibold text-accent"
                                : "border-border text-text-2",
                            ].join(" ")}
                          >
                            <span>{shortMonthLabel(month.key)}</span>
                            <span className="tabnum text-[11px] opacity-60">{month.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div
                className="mx-5 mt-2 flex gap-3 pt-4"
                style={{ borderTop: "1px solid var(--divider)" }}
              >
                <button
                  type="button"
                  onClick={clearDraftDateFilter}
                  disabled={!draftYear && !draftMonth}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl border border-border text-[15px] font-medium text-text-2 disabled:opacity-40"
                >
                  Clear date
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSheetView("main")}
                  className="flex h-11 flex-[1.4] items-center justify-center rounded-xl bg-accent text-[15px] font-semibold text-black"
                >
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="px-5 pb-3">
                <p className="text-[17px] font-semibold">Filter</p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={!draftIncludeArchived}
                onClick={() => setDraftIncludeArchived((current) => !current)}
                className="mx-5 mb-3 flex min-h-14 w-[calc(100%-2.5rem)] items-center gap-3 border-y border-divider text-left"
              >
                <span className="flex-1 text-[15px] text-foreground">Hide archived</span>
                <span
                  className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${
                    draftIncludeArchived ? "bg-surface-muted" : "bg-accent"
                  }`}
                >
                  <span
                    className={`absolute left-[2px] top-[2px] size-[27px] rounded-full bg-white transition-transform ${
                      draftIncludeArchived ? "" : "translate-x-5"
                    }`}
                  />
                </span>
              </button>

              <SheetSection className="pb-1 pt-0">
                <SheetSectionHeader>Rating</SheetSectionHeader>
                <div className="flex gap-1.5 pb-3">
                  {RATING_OPS.map((op) => (
                    <button
                      key={op}
                      type="button"
                      aria-pressed={draftRatingOp === op}
                      onClick={() => setDraftRatingOp(op)}
                      className={[
                        "flex min-h-9 w-9 items-center justify-center rounded-xl border text-[14px]",
                        draftRatingOp === op
                          ? "border-accent/30 bg-accent/15 font-semibold text-accent"
                          : "border-border text-text-2",
                      ].join(" ")}
                    >
                      {OP_SYMBOL[op]}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-4 rounded-xl bg-surface-muted px-4 py-2">
                    <button
                      type="button"
                      className="text-[20px] font-light text-text-2 active:text-foreground"
                      onClick={() =>
                        setDraftRatingVal((v) => (v === null || v <= 1 ? null : v - 1))
                      }
                    >
                      −
                    </button>
                    <span className="tabnum min-w-[20px] text-center text-[20px] font-semibold text-accent">
                      {draftRatingVal ?? "—"}
                    </span>
                    <button
                      type="button"
                      className="text-[20px] font-light text-text-2 active:text-foreground"
                      onClick={() =>
                        setDraftRatingVal((v) => (v === null ? 7 : Math.min(v + 1, 10)))
                      }
                    >
                      +
                    </button>
                  </div>
                  {draftRatingVal !== null ? (
                    <span className="text-[12px] text-text-faint">
                      rated {OP_SYMBOL[draftRatingOp]} {draftRatingVal}
                    </span>
                  ) : (
                    <span className="text-[12px] text-text-faint">tap + to set a rating filter</span>
                  )}
                </div>
              </SheetSection>

              <SheetSectionDivider />

              {availableTags.length > 0 && (
                <>
                  <SheetSection>
                    <SheetSectionHeader>Tags</SheetSectionHeader>
                    <SheetScrollBleed className="flex gap-2 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {availableTags.map((tag) => {
                        const active = draftTags.has(tag.name);
                        return (
                          <button
                            key={tag.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleDraftTag(tag.name)}
                            className={[
                              "min-h-9 shrink-0 rounded-full border px-3 text-[13px]",
                              active
                                ? "border-accent/30 bg-accent/15 font-semibold text-accent"
                                : "border-border text-text-2",
                            ].join(" ")}
                          >
                            {tag.name}
                          </button>
                        );
                      })}
                    </SheetScrollBleed>
                  </SheetSection>
                  <SheetSectionDivider />
                </>
              )}

              <SheetSection>
                <SheetSectionHeader>Watched with</SheetSectionHeader>
                <div className="flex flex-wrap gap-2">
                  <FilterChip
                    active={draftCompanion === "with"}
                    label={companion}
                    count={filterOptions.companionCount}
                    onClick={() => setDraftCompanion((current) => current === "with" ? undefined : "with")}
                  />
                  <FilterChip
                    active={draftCompanion === "without"}
                    label={`Without ${companion}`}
                    count={filterOptions.withoutCompanionCount}
                    onClick={() => setDraftCompanion((current) => current === "without" ? undefined : "without")}
                  />
                </div>
              </SheetSection>
              <SheetSectionDivider />

              <SheetSection>
                <SheetSectionHeader>Watched at</SheetSectionHeader>
                <div className="flex flex-wrap gap-2">
                  {watchPlaces.map((place) => (
                    <FilterChip
                      key={place}
                      active={draftPlace === place}
                      label={watchPlaceLabels[place]}
                      count={filterOptions.placeCounts[place]}
                      onClick={() => setDraftPlace((current) => current === place ? undefined : place)}
                    />
                  ))}
                </div>
              </SheetSection>
              <SheetSectionDivider />

              {filterOptions.genres.length > 0 && (
                <>
                  <SheetSection>
                    <SheetSectionHeader>Genre</SheetSectionHeader>
                    <div className="flex flex-wrap gap-2">
                      {filterOptions.genres.slice(0, 12).map((genre) => (
                        <FilterChip
                          key={genre.key}
                          active={draftGenre === genre.label}
                          label={genre.label}
                          count={genre.count}
                          onClick={() => setDraftGenre((current) => current === genre.label ? undefined : genre.label)}
                        />
                      ))}
                    </div>
                  </SheetSection>
                  <SheetSectionDivider />
                </>
              )}

              {filterOptions.languages.length > 0 && (
                <>
                  <SheetSection>
                    <SheetSectionHeader>Language</SheetSectionHeader>
                    <div className="flex flex-wrap gap-2">
                      {filterOptions.languages.slice(0, 12).map((language) => (
                        <FilterChip
                          key={language.key}
                          active={draftLanguage === language.key}
                          label={language.label}
                          count={language.count}
                          onClick={() => setDraftLanguage((current) => current === language.key ? undefined : language.key)}
                        />
                      ))}
                    </div>
                  </SheetSection>
                  <SheetSectionDivider />
                </>
              )}

              {filterOptions.years.length > 0 && (
                <>
                  <SheetSection>
                    <SheetSectionHeader>Watched date</SheetSectionHeader>
                    <button
                      type="button"
                      onClick={() => setFilterSheetView("date")}
                      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-border px-3 text-left active:bg-tap-active"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-semibold text-foreground">
                          {draftDateLabel}
                        </span>
                        <span className="block text-[12px] text-text-faint">
                          Change watched date
                        </span>
                      </span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-text-faint" strokeWidth={2.2} />
                    </button>
                  </SheetSection>
                  <SheetSectionDivider />
                </>
              )}

              <div className="mx-5 mt-4 flex gap-3">
                <button
                  type="button"
                  onClick={clearDraftFilters}
                  disabled={!hasDraftFilter}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl border border-border text-[15px] font-medium text-text-2 disabled:opacity-40"
                >
                  Clear filters
                </button>
                <button
                  type="button"
                  onClick={applyFilters}
                  className="flex h-11 flex-[1.6] items-center justify-center rounded-xl bg-accent text-[15px] font-semibold text-black"
                >
                  Apply filters
                </button>
              </div>
            </>
          )}
        </BottomSheet>
      )}
    </>
  );

}

const emptyActiveFilters: MovieLibraryActiveFilters = {
  tags: [],
  ratingOp: ">=",
  ratingVal: null,
};

const emptyFilterOptions: MovieLibraryFilterOptions = {
  genres: [],
  languages: [],
  years: [],
  months: [],
  companionCount: 0,
  withoutCompanionCount: 0,
  placeCounts: { home: 0, theatre: 0, flight: 0 },
};

function initialSortState(sortOptions: SortOption[]) {
  return {
    key: sortOptions[0].key,
    dir: sortOptions[0].defaultDir,
  };
}

function storedSortState(storageKey: string, sortOptions: SortOption[]) {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const sortStr = window.localStorage.getItem(storageKey);
    if (!sortStr) {
      return null;
    }

    const parsed = JSON.parse(sortStr) as { key: SortKey; dir: SortDir };
    if (sortOptions.some((option) => option.key === parsed.key) && (parsed.dir === "asc" || parsed.dir === "desc")) {
      return parsed;
    }
  } catch {}

  return null;
}

function FilterChip({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={[
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px]",
        active
          ? "border-accent/30 bg-accent/15 font-semibold text-accent"
          : "border-border text-text-2",
      ].join(" ")}
    >
      <span>{label}</span>
      <span className="tabnum text-[11px] opacity-60">{count}</span>
    </button>
  );
}

function clearFilterParams(params: URLSearchParams) {
  for (const key of ["genre", "language", "tag", "ratingOp", "rating", "year", "month", "archived", "companion", "place"]) {
    params.delete(key);
  }
}

function countActiveFilters(filters: MovieLibraryActiveFilters) {
  let count = 0;
  if (filters.genre) count += 1;
  if (filters.language) count += 1;
  if (filters.tags.length > 0) count += filters.tags.length;
  if (filters.ratingVal !== null) count += 1;
  if (filters.month || filters.year) count += 1;
  if (filters.includeArchived) count += 1;
  if (filters.withCompanion || filters.withoutCompanion) count += 1;
  if (filters.place) count += 1;
  return count;
}

type FilterChipKind =
  | "genre"
  | "language"
  | "tag"
  | "rating"
  | "date"
  | "archived"
  | "companion"
  | "place";

function activeFilterChipItems(filters: MovieLibraryActiveFilters, companion: string) {
  const chips: Array<{ kind: FilterChipKind; label: string; value?: string }> = [];

  if (filters.withoutCompanion) {
    chips.push({ kind: "companion", label: `Without ${companion}` });
  }
  if (filters.withCompanion) {
    chips.push({ kind: "companion", label: `With ${companion}` });
  }
  if (filters.place) {
    chips.push({ kind: "place", label: watchPlaceLabels[filters.place] });
  }

  if (filters.month) {
    chips.push({ kind: "date", label: monthLabel(filters.month) });
  } else if (filters.year) {
    chips.push({ kind: "date", label: filters.year });
  }
  if (filters.ratingVal !== null) {
    chips.push({ kind: "rating", label: `Rating ${OP_SYMBOL[filters.ratingOp]} ${filters.ratingVal}` });
  }
  for (const tag of filters.tags) {
    chips.push({ kind: "tag", label: tag, value: tag });
  }
  if (filters.genre) {
    chips.push({ kind: "genre", label: filters.genre });
  }
  if (filters.language) {
    chips.push({ kind: "language", label: languageLabel(filters.language) });
  }
  if (filters.includeArchived) {
    chips.push({ kind: "archived", label: "Archived shown" });
  }

  return chips;
}

function summarizeFilters(filters: MovieLibraryActiveFilters, companion: string) {
  const count = countActiveFilters(filters);
  if (count > 1) return `${count} filters`;
  if (filters.withCompanion) return `With ${companion}`;
  if (filters.withoutCompanion) return `Without ${companion}`;
  if (filters.place) return watchPlaceLabels[filters.place];
  if (filters.genre) return filters.genre;
  if (filters.language) return languageLabel(filters.language);
  if (filters.month) return monthLabel(filters.month);
  if (filters.year) return `Year: ${filters.year}`;
  if (filters.tags[0]) return filters.tags[0];
  if (filters.ratingVal !== null) return `Rating ${OP_SYMBOL[filters.ratingOp]} ${filters.ratingVal}`;
  if (filters.includeArchived) return "Archived shown";
  return "Filter";
}

function companionChoice(filters: MovieLibraryActiveFilters) {
  if (filters.withCompanion) return "with";
  return filters.withoutCompanion ? "without" : undefined;
}

function yearFromMonth(month: string | undefined) {
  return month?.slice(0, 4);
}

function shortMonthLabel(month: string) {
  const date = new Date(`${month}-01T12:00:00Z`);
  return new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(date);
}

function monthLabel(month: string) {
  const date = new Date(`${month}-01T12:00:00Z`);
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

function languageLabel(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

function sameSort(
  left: { key: SortKey; dir: SortDir },
  right: { key: SortKey; dir: SortDir },
) {
  return left.key === right.key && left.dir === right.dir;
}

function libraryHref(movie: LibraryMovie["movie"]) {
  return movie.type === "show" ? `/show/${movie.id}/episodes` : `/movie/${movie.id}`;
}

function libraryTypeLabel(type: MediaTypeFilter) {
  if (type === "movie") {
    return "Movies";
  }

  if (type === "show") {
    return "Shows";
  }

  return "All";
}

function appendFilterParams(
  params: URLSearchParams,
  filters: MovieLibraryActiveFilters,
) {
  if (filters.genre) params.set("genre", filters.genre);
  if (filters.language) params.set("language", filters.language);
  for (const tag of filters.tags) {
    params.append("tag", tag);
  }
  if (filters.ratingVal !== null) {
    params.set("ratingOp", filters.ratingOp);
    params.set("rating", String(filters.ratingVal));
  }
  if (filters.month) {
    params.set("month", filters.month);
  } else if (filters.year) {
    params.set("year", filters.year);
  }
  if (filters.includeArchived) params.set("archived", "show");
  const companionParam = companionChoice(filters);
  if (companionParam) params.set("companion", companionParam);
  if (filters.place) params.set("place", filters.place);
}
