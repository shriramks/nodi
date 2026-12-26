"use client";

import type { ReactNode } from "react";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, LoaderCircle } from "lucide-react";

import { BackButton } from "@/components/navigation/back-button";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { CollapsibleSeason } from "@/components/show/collapsible-season";
import { episodeDomId, SeasonPill } from "@/components/show/season-pill";
import { MediaInfoPanel } from "@/components/media/media-info-panel";
import { SeasonRatingSheet } from "@/components/show/show-state-actions";
import { ShowContextLine, useWatchContext } from "@/components/watch/watch-context";
import type { WatchContextTarget } from "@/lib/media/watch-context";
import {
  AutoSyncFailedNotice,
  type RefreshResult,
} from "@/components/show/show-state-actions";
import type { Episode, MediaStatus, MediaWatchActivity, Tag } from "@/lib/db/types";
import { countShowProgress } from "@/lib/show/progress";
import { formatDate } from "@/lib/media/format";

type ToggleEpisodeWatched = (
  showId: string,
  episodeId: string,
  watched: boolean,
) => Promise<WatchContextTarget | null>;
type MarkSeasonWatched = (
  showId: string,
  seasonNumber: number,
) => Promise<WatchContextTarget | null>;

type ShowEpisode = Episode & {
  watchActivity?: MediaWatchActivity[];
};

type ShowSeason = {
  seasonNumber: number;
  episodes: ShowEpisode[];
};

type EpisodeListShow = {
  id: string;
  title: string;
  poster_path: string | null;
  release_year: number | null;
  original_language: string | null;
  primary_genre_name: string | null;
  tmdb_vote_average: number | null;
  tmdb_vote_count: number | null;
  tags?: Tag[];
  seasons: ShowSeason[];
  userStatus?: MediaStatus | null;
  personalRating?: number | null;
  seasonRatings?: Record<string, number>;
};

type ShowEpisodeListViewProps = {
  autoSyncFailed?: boolean;
  onToggleEpisodeWatched: ToggleEpisodeWatched;
  onMarkSeasonWatched: MarkSeasonWatched;
  ratingPicker?: ReactNode;
  refreshFromTmdb?: () => Promise<RefreshResult>;
  show: EpisodeListShow;
};

export function ShowEpisodeListView({
  autoSyncFailed,
  onToggleEpisodeWatched,
  onMarkSeasonWatched,
  ratingPicker,
  refreshFromTmdb,
  show,
}: ShowEpisodeListViewProps) {
  const [showSpecials, setShowSpecials] = useState(false);
  const regularSeasons = show.seasons.filter((s) => s.seasonNumber !== 0);
  const specialsSeasons = show.seasons.filter((s) => s.seasonNumber === 0);
  const hasSpecials = specialsSeasons.some((s) => s.episodes.length > 0);
  const visibleSeasons = showSpecials ? show.seasons : regularSeasons;
  const lastWatched = lastWatchedEpisode(regularSeasons);
  const [expandedSeasons, setExpandedSeasons] = useState<ReadonlySet<number>>(() => {
    const current = lastWatched?.season_number ?? currentSeasonNumber(regularSeasons);
    return new Set(current === null ? [] : [current]);
  });

  function toggleSeason(seasonNumber: number) {
    setExpandedSeasons((previous) => {
      const next = new Set(previous);
      if (!next.delete(seasonNumber)) next.add(seasonNumber);
      return next;
    });
  }

  function expandSeason(seasonNumber: number) {
    setExpandedSeasons((previous) =>
      previous.has(seasonNumber) ? previous : new Set(previous).add(seasonNumber),
    );
  }

  const { watched: watchedCount, total: totalCount } = countShowProgress(show.seasons);
  const status = show.userStatus ? effectiveStatus(show.userStatus, watchedCount, totalCount) : null;
  const headingLabel =
    totalCount === 0
      ? "Episodes"
      : status === "done"
        ? "Done"
        : status === "stopped"
          ? "Archived"
          : status === "watching"
            ? "Watching"
            : "Episodes";
  const countLine =
    totalCount > 0 && watchedCount > 0 && watchedCount < totalCount
      ? `${watchedCount} of ${totalCount} episodes`
      : totalCount > 0
        ? `${totalCount} episodes`
        : null;

  return (
    <main className={["-mx-4 -mt-6", regularSeasons.length > 1 ? "pb-24" : "pb-4"].join(" ")}>
      <header
        className="sticky top-0 z-20 grid min-h-[78px] grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2 border-b border-divider bg-background/90 px-4 pb-2 backdrop-blur"
        style={{ paddingTop: "calc(0.875rem + env(safe-area-inset-top))" }}
      >
        <BackButton className="-ml-1 flex h-11 items-center gap-0.5 text-foreground" />
        <h1 className="truncate text-center text-[21px] font-bold leading-[1.15]">{show.title}</h1>
        <Link
          className="inline-flex min-h-[42px] items-center rounded-full bg-accent/15 px-4 text-[15px] font-bold text-accent active:opacity-70"
          href={`/show/${show.id}`}
        >
          Show
        </Link>
      </header>

      {autoSyncFailed && refreshFromTmdb ? (
        <div className="px-4 pt-3">
          <AutoSyncFailedNotice refreshFromTmdb={refreshFromTmdb} />
        </div>
      ) : null}

      <MediaInfoPanel
        className="border-b border-divider px-4 py-4"
        title={show.title}
        posterPath={show.poster_path}
        releaseYear={show.release_year}
        originalLanguage={show.original_language}
        primaryGenreName={show.primary_genre_name}
        tmdbVoteAverage={show.tmdb_vote_average}
        tmdbVoteCount={show.tmdb_vote_count}
        tags={show.tags}
        personalRating={show.personalRating}
        ratingPicker={ratingPicker}
        statusLabel={countLine ? `${headingLabel} · ${countLine}` : null}
        contextLine={
          <ShowContextLine
            showId={show.id}
            title={show.title}
            watches={show.seasons.flatMap((season) =>
              season.episodes.flatMap((episode) => episode.watchActivity ?? []),
            )}
          />
        }
        statusClassName={
          status === "done" ? "text-watched" : status === "stopped" ? "text-text-muted" : "text-accent"
        }
      />

      {regularSeasons.length > 0 ? (
        <div>
          {visibleSeasons.map((season) => {
            const seasonWatched = season.episodes.filter(
              (ep) => (ep.watchActivity?.length ?? 0) > 0,
            ).length;
            const unwatchedCount = season.episodes.length - seasonWatched;
            return (
              <CollapsibleSeason
                episodeCount={season.episodes.length}
                expanded={expandedSeasons.has(season.seasonNumber)}
                onToggle={() => toggleSeason(season.seasonNumber)}
                key={season.seasonNumber}
                seasonNumber={season.seasonNumber}
                seasonRating={
                  seasonWatched > 0 && season.seasonNumber !== 0 ? (
                    <SeasonRatingSheet
                      currentRating={show.seasonRatings?.[String(season.seasonNumber)] ?? null}
                      seasonNumber={season.seasonNumber}
                      showId={show.id}
                    />
                  ) : null
                }
                seasonWatchControl={
                  unwatchedCount > 0 ? (
                    <SeasonWatchButton
                      onMarkSeasonWatched={onMarkSeasonWatched}
                      seasonNumber={season.seasonNumber}
                      showId={show.id}
                      showTitle={show.title}
                      unwatchedCount={unwatchedCount}
                    />
                  ) : null
                }
                watchedCount={seasonWatched}
              >
                {season.episodes.map((episode) => (
                  <EpisodeRow
                    episode={episode}
                    key={episode.id}
                    onToggleEpisodeWatched={onToggleEpisodeWatched}
                    showId={show.id}
                    showTitle={show.title}
                  />
                ))}
              </CollapsibleSeason>
            );
          })}
          {hasSpecials ? (
            <button
              className="w-full px-4 py-3 text-left text-[14px] text-text-muted active:opacity-70"
              onClick={() => setShowSpecials((v) => !v)}
              type="button"
            >
              {showSpecials ? "Hide Specials" : "Show Specials"}
            </button>
          ) : null}
        </div>
      ) : (
        <p className="px-4 py-5 text-[15px] leading-[1.4] text-text-muted">
          No episode details available.
        </p>
      )}
      {regularSeasons.length > 1 ? (
        <SeasonPill
          expandedSeasons={expandedSeasons}
          initialEpisodeId={lastWatched?.id ?? null}
          onExpandSeason={expandSeason}
          seasons={regularSeasons.map((season) => ({
            episodeIds: season.episodes.map((episode) => episode.id),
            seasonNumber: season.seasonNumber,
          }))}
        />
      ) : null}
    </main>
  );
}

function lastWatchedEpisode(seasons: ShowSeason[]): ShowEpisode | null {
  let latest: ShowEpisode | null = null;
  let latestAt = Number.NEGATIVE_INFINITY;
  for (const season of seasons) {
    for (const episode of season.episodes) {
      for (const log of episode.watchActivity ?? []) {
        const at = Date.parse(log.watched_at);
        if (at > latestAt) {
          latestAt = at;
          latest = episode;
        }
      }
    }
  }
  return latest;
}

function currentSeasonNumber(seasons: ShowSeason[]): number | null {
  // Last season with some (but not all) episodes watched
  let lastInProgress: number | null = null;
  for (const season of seasons) {
    const watched = season.episodes.filter((ep) => (ep.watchActivity?.length ?? 0) > 0).length;
    if (watched > 0 && watched < season.episodes.length) {
      lastInProgress = season.seasonNumber;
    }
  }
  if (lastInProgress !== null) return lastInProgress;

  // First season with any unwatched episodes
  for (const season of seasons) {
    if (season.episodes.some((ep) => (ep.watchActivity?.length ?? 0) === 0)) {
      return season.seasonNumber;
    }
  }

  // All watched: expand the last season
  if (seasons.length > 0) return seasons[seasons.length - 1].seasonNumber;

  return null;
}

function effectiveStatus(
  status: MediaStatus,
  watchedCount: number,
  totalCount: number,
): MediaStatus {
  if (totalCount > 0 && watchedCount >= totalCount) return "done";
  return status;
}

function EpisodeWatchButton({
  episodeId,
  isWatched,
  onToggleEpisodeWatched,
  showId,
  showTitle,
}: {
  showTitle: string;
  episodeId: string;
  isWatched: boolean;
  onToggleEpisodeWatched: ToggleEpisodeWatched;
  showId: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [optimisticWatched, setOptimisticWatched] = useState(isWatched);
  const { open } = useWatchContext();

  function toggle() {
    const nextWatched = !optimisticWatched;
    setOptimisticWatched(nextWatched);
    startTransition(async () => {
      try {
        open(
          await onToggleEpisodeWatched(showId, episodeId, nextWatched),
          showTitle,
          "All episodes",
        );
      } catch {
        setOptimisticWatched(!nextWatched);
      }
    });
  }

  return (
    <button
      aria-label={optimisticWatched ? "Mark episode unwatched" : "Mark episode watched"}
      className={[
        "grid h-11 w-11 place-items-center rounded-full active:opacity-70 disabled:opacity-50",
        optimisticWatched ? "bg-accent text-black" : "bg-surface text-text-muted",
      ].join(" ")}
      disabled={isPending}
      onClick={toggle}
      type="button"
    >
      {isPending ? (
        <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin" strokeWidth={2.2} />
      ) : (
        <Check aria-hidden="true" className="h-5 w-5" strokeWidth={2.7} />
      )}
    </button>
  );
}

function SeasonWatchButton({
  onMarkSeasonWatched,
  seasonNumber,
  showId,
  showTitle,
  unwatchedCount,
}: {
  showTitle: string;
  onMarkSeasonWatched: MarkSeasonWatched;
  seasonNumber: number;
  showId: string;
  unwatchedCount: number;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { open } = useWatchContext();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function markSeason() {
    setError(null);
    startTransition(async () => {
      try {
        const watch = await onMarkSeasonWatched(showId, seasonNumber);
        setConfirmOpen(false);
        open(watch, showTitle, "All episodes");
      } catch {
        setError("Season was not saved. Try again.");
      }
    });
  }

  return (
    <>
      <button
        className="inline-flex min-h-8 items-center px-1 text-[12px] font-bold text-text-2 active:opacity-70"
        onClick={() => setConfirmOpen(true)}
        type="button"
      >
        Mark all
      </button>

      {confirmOpen ? (
        <BottomSheet
          ariaLabel="Mark season watched"
          contentClassName="px-5 pt-3"
          dismissButtonLabel="Close confirmation"
          onClose={() => setConfirmOpen(false)}
        >
          <p className="text-[17px] font-semibold text-foreground">Mark season watched?</p>
          <p className="mt-2 text-[14px] leading-[1.35] text-text-2">
            {unwatchedCount} {unwatchedCount === 1 ? "episode" : "episodes"} will be marked watched.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button
              className="flex min-h-11 items-center justify-center rounded-xl border border-border px-3 text-[15px] font-semibold text-text-2 active:opacity-70 disabled:opacity-50"
              disabled={isPending}
              onClick={() => setConfirmOpen(false)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-[15px] font-semibold text-black active:opacity-70 disabled:opacity-50"
              disabled={isPending}
              onClick={markSeason}
              type="button"
            >
              {isPending ? (
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
              ) : null}
              Mark watched
            </button>
          </div>
          {error ? <p className="mt-3 text-[13px] text-unsynced">{error}</p> : null}
        </BottomSheet>
      ) : null}
    </>
  );
}

function EpisodeRow({
  episode,
  onToggleEpisodeWatched,
  showId,
  showTitle,
}: {
  showTitle: string;
  episode: ShowEpisode;
  onToggleEpisodeWatched: ToggleEpisodeWatched;
  showId: string;
}) {
  const isWatched = (episode.watchActivity?.length ?? 0) > 0;
  const airDate = episode.air_date ? formatDate(episode.air_date) : null;

  return (
    <div id={episodeDomId(episode.id)} className="grid min-h-[48px] grid-cols-[56px_minmax(0,1fr)_auto_44px] items-center gap-2 border-b border-divider px-4 py-1 last:border-b-0">
      <Link
        aria-label={`${episode.title} episode detail`}
        className="tabnum text-[13px] font-semibold leading-[1.2] text-text-2 active:opacity-70"
        href={`/show/${showId}/episode/${episode.id}`}
      >
        S{episode.season_number.toString().padStart(2, "0")}E
        {episode.episode_number.toString().padStart(2, "0")}
      </Link>
      <Link
        aria-label={`${episode.title} episode detail`}
        className="min-w-0 active:opacity-70"
        href={`/show/${showId}/episode/${episode.id}`}
      >
        <p className="truncate text-[16px] font-bold leading-[1.15] text-foreground">
          {episode.title}
        </p>
      </Link>
      <Link
        aria-hidden="true"
        className="tabnum text-right text-[12px] leading-[1.15] text-text-2 active:opacity-70"
        href={`/show/${showId}/episode/${episode.id}`}
        tabIndex={-1}
      >
        {airDate ?? null}
      </Link>
      <div className="justify-self-end">
        <EpisodeWatchButton
          episodeId={episode.id}
          isWatched={isWatched}
          onToggleEpisodeWatched={onToggleEpisodeWatched}
          showId={showId}
          showTitle={showTitle}
        />
      </div>
    </div>
  );
}

