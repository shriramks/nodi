import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { Archive, Film } from "lucide-react";

import { PosterCard } from "@/components/movie/poster-card";
import { SettingsSheet } from "@/components/settings/settings-sheet";
import { NewEpisodeCheck } from "@/components/show/new-episode-check";
import { PageHeader, Section, SectionHeader } from "@/components/ui/section";
import { listUpNextShows } from "@/lib/db/queries";
import type { WatchingShow } from "@/lib/db/types";
import { tmdbImage } from "@/lib/providers/tmdb/images";

export const metadata: Metadata = {
  title: "Up Next",
};

export default async function UpNextPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>;
}) {
  const hideArchived = (await searchParams).archived !== "show";
  const shows = await listUpNextShows({ includeArchived: !hideArchived });
  const [hero, ...others] = shows;

  return (
    <main>
      <NewEpisodeCheck />
      <PageHeader
        title="Up Next"
        className="pb-3"
        action={
          <div className="flex items-center gap-1">
            <ArchivedToggle showArchived={!hideArchived} />
            <SettingsSheet />
          </div>
        }
      />

      {hero ? (
        <>
          <Section className="pb-5">
            <SectionHeader>Continue</SectionHeader>
            <HeroCard show={hero} />
          </Section>

          {others.length > 0 && (
            <Section className="pb-5">
              <SectionHeader>Also up next</SectionHeader>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-2 gap-y-3">
                {others.map((show) => (
                  <ShowTile key={show.id} show={show} />
                ))}
              </div>
            </Section>
          )}
        </>
      ) : (
        <p className="pb-5 text-[15px] leading-[1.4] text-text-2">
          Nothing to watch next. New episodes of your shows will appear here.
        </p>
      )}
    </main>
  );
}

// Grey while archived shows are hidden (the default), accent while they are listed.
function ArchivedToggle({ showArchived }: { showArchived: boolean }) {
  return (
    <Link
      href={showArchived ? "/watching" : "/watching?archived=show"}
      replace
      role="button"
      aria-label="Show archived"
      aria-pressed={showArchived}
      className={`flex size-11 items-center justify-center rounded-full active:bg-tap-active ${
        showArchived ? "bg-accent/10 text-accent" : "text-text-2"
      }`}
    >
      <Archive aria-hidden="true" className="h-5 w-5" strokeWidth={2.2} />
    </Link>
  );
}

function episodeHref(show: WatchingShow) {
  return `/show/${show.id}/episode/${show.nextEpisode.id}`;
}

function episodeLabel(show: WatchingShow) {
  const next = show.nextEpisode;
  return `S${next.seasonNumber} · E${next.episodeNumber} · ${next.title}`;
}

function remainingLabel(show: WatchingShow) {
  const left = `${show.remainingEpisodeCount} left`;
  return show.isArchived ? `Archived · ${left}` : left;
}

function progressPercent(show: WatchingShow) {
  if (show.totalEpisodeCount === 0) return 0;
  return Math.min(100, Math.round((show.watchedEpisodeCount / show.totalEpisodeCount) * 100));
}

function HeroCard({ show }: { show: WatchingShow }) {
  return (
    <Link href={episodeHref(show)} className="block overflow-hidden rounded-2xl bg-surface active:opacity-70">
      <div className="relative aspect-video bg-surface-muted">
        {show.backdropPath ? (
          <Image
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover"
            {...tmdbImage(show.backdropPath, "heroBackdrop")}
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Film aria-hidden="true" className="h-8 w-8 text-text-faint" strokeWidth={1.6} />
          </div>
        )}
      </div>
      <div className="p-4">
        <p className="truncate text-[20px] font-semibold leading-[1.2]">{show.title}</p>
        <p className="mb-3 mt-1 truncate text-[13px] text-text-2">{episodeLabel(show)}</p>
        <div className="h-1 overflow-hidden rounded-full bg-divider">
          <div className="h-full rounded-full bg-accent" style={{ width: `${progressPercent(show)}%` }} />
        </div>
        <p className="tabnum mt-2 text-[11px] text-text-muted">{remainingLabel(show)}</p>
      </div>
    </Link>
  );
}

function ShowTile({ show }: { show: WatchingShow }) {
  return (
    <div>
      <PosterCard movieId={show.id} title={show.title} posterPath={show.posterPath} href={episodeHref(show)} />
      <p className="tabnum mt-1.5 text-center text-[13px] text-text-2">{show.remainingEpisodeCount} left</p>
      {show.isArchived && <p className="text-center text-[11px] text-text-muted">Archived</p>}
    </div>
  );
}
