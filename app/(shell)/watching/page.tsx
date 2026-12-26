import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { Archive, Film } from "lucide-react";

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
      <PageHeader title="Up Next" className="pb-3" action={<SettingsSheet />} />

      <Link
        href={hideArchived ? "/watching?archived=show" : "/watching"}
        replace
        aria-pressed={hideArchived}
        role="button"
        className={[
          "mb-4 inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-[13px] active:opacity-70",
          hideArchived ? "border-accent/40 font-semibold text-accent" : "border-border text-text-2",
        ].join(" ")}
      >
        <Archive aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
        Hide archived
      </Link>

      {hero ? (
        <>
          <Section className="pb-5">
            <SectionHeader>Continue</SectionHeader>
            <HeroCard show={hero} />
          </Section>

          {others.length > 0 && (
            <Section className="pb-5">
              <SectionHeader>Also up next</SectionHeader>
              <div>
                {others.map((show) => (
                  <ShowRow key={show.id} show={show} />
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

function episodeLabel(show: WatchingShow) {
  const next = show.nextEpisode;
  const label = `S${next.seasonNumber} · E${next.episodeNumber} — ${next.title}`;
  return show.isArchived ? `Archived · ${label}` : label;
}

function progressPercent(show: WatchingShow) {
  if (show.totalEpisodeCount === 0) return 0;
  return Math.min(100, Math.round((show.watchedEpisodeCount / show.totalEpisodeCount) * 100));
}

function HeroCard({ show }: { show: WatchingShow }) {
  const href = `/show/${show.id}/episode/${show.nextEpisode.id}`;

  return (
    <Link href={href} className="block overflow-hidden rounded-2xl bg-surface active:opacity-70">
      <div className="relative h-[150px] bg-surface-muted">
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
      <div className="p-3.5">
        <p className="truncate text-[18px] font-bold leading-[1.2]">{show.title}</p>
        <p className="mb-2.5 mt-0.5 truncate text-[13px] text-text-2">{episodeLabel(show)}</p>
        <ProgressBar percent={progressPercent(show)} />
      </div>
    </Link>
  );
}

function ShowRow({ show }: { show: WatchingShow }) {
  return (
    <Link href={`/show/${show.id}/episodes`} className="flex min-h-12 items-center gap-3 py-2 active:opacity-70">
      <div className="relative flex h-[54px] w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-muted">
        {show.posterPath ? (
          <Image
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover"
            {...tmdbImage(show.posterPath, "gridPoster")}
          />
        ) : (
          <Film aria-hidden="true" className="h-4 w-4 text-text-faint" strokeWidth={1.8} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{show.title}</p>
        <p className="tabnum mt-0.5 truncate text-[12px] text-text-2">
          {episodeLabel(show)}
        </p>
        <ProgressBar percent={progressPercent(show)} className="mt-1.5 w-[60px]" />
      </div>
    </Link>
  );
}

function ProgressBar({ percent, className = "" }: { percent: number; className?: string }) {
  return (
    <div className={`h-1 overflow-hidden rounded-full bg-divider ${className}`}>
      <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
    </div>
  );
}
