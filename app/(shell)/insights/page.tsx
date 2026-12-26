import type { Metadata } from "next";
import { Film, Heart } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { getCompanionTagName, getInsightsPageData } from "@/lib/db/queries";
import type { Insights, InsightsTitle, InsightsYear, LibraryStats } from "@/lib/db/types";
import { PosterCard } from "@/components/movie/poster-card";
import { SettingsSheet } from "@/components/settings/settings-sheet";
import { InsightRow, InsightRows } from "@/components/ui/insight-row";
import { PageHeader, Section, SectionHeader } from "@/components/ui/section";
import { companionLabel, formatHours, formatRuntime } from "@/lib/media/format";
import { tmdbImage } from "@/lib/providers/tmdb/images";

export const metadata: Metadata = {
  title: "Insights",
};

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year } = await searchParams;
  const { stats, insights } = await getInsightsPageData(year ? Number(year) : undefined);
  const companion = companionLabel(getCompanionTagName());
  const hasData = stats.watchedCount > 0 || stats.watchEventCount > 0;

  return (
    <main>
      <PageHeader title="Insights" className="pb-4" action={<SettingsSheet />} />

      {hasData ? (
        <div className="space-y-6">
          <Section>
            <SectionHeader>All-time</SectionHeader>
            <AllTime stats={stats} />
          </Section>

          {insights.year ? (
            <>
              <Section>
                <YearPicker years={insights.years} selected={insights.year.year} />
                <YearTotal year={insights.year} />
              </Section>

              {insights.year.favourites.length > 0 && (
                <Section>
                  <SectionHeader>Favourites of {insights.year.year}</SectionHeader>
                  <Favourites titles={insights.year.favourites} />
                </Section>
              )}

              {insights.year.companion && (
                <Section>
                  <SectionHeader>
                    With {companion} in {insights.year.year}
                  </SectionHeader>
                  <CompanionRows totals={insights.year.companion} />
                </Section>
              )}
            </>
          ) : null}

          {insights.onThisDay && (
            <Section>
              <SectionHeader>On this day</SectionHeader>
              <OnThisDay title={insights.onThisDay} companion={companion} />
            </Section>
          )}
        </div>
      ) : (
        <p className="pt-6 text-[15px] leading-[1.4] text-text-2">
          No watch history yet. Mark something watched to see insights.
        </p>
      )}
    </main>
  );
}

function titleHref(title: InsightsTitle) {
  return `/${title.type}/${title.mediaId}`;
}

function AllTime({ stats }: { stats: LibraryStats }) {
  const figures = [
    { value: stats.movieRuntimeMinutes + stats.showRuntimeMinutes, label: "total" },
    {
      value: stats.movieRuntimeMinutes,
      label: `${stats.movieCount} ${stats.movieCount === 1 ? "movie" : "movies"}`,
    },
    {
      value: stats.showRuntimeMinutes,
      label: `${stats.showCount} ${stats.showCount === 1 ? "show" : "shows"}`,
    },
  ];

  return (
    <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-surface px-4 py-3">
      {figures.map((figure, index) => (
        <div key={index} className="flex flex-col-reverse justify-end">
          <dt className="text-[13px] leading-[1.4] text-text-2">{figure.label}</dt>
          <dd className="tabnum text-[17px] font-bold leading-[1.3]">{formatRuntime(figure.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function YearPicker({ years, selected }: { years: number[]; selected: number }) {
  return (
    <nav aria-label="Year" className="flex overflow-x-auto rounded-xl bg-surface p-1">
      {years.map((year) => (
        <Link
          key={year}
          href={`/insights?year=${year}`}
          replace
          scroll={false}
          aria-current={year === selected ? "page" : undefined}
          className={[
            "tabnum flex min-h-11 min-w-16 flex-1 items-center justify-center rounded-lg text-[13px]",
            year === selected ? "bg-accent/10 font-semibold text-accent" : "text-text-2 active:opacity-70",
          ].join(" ")}
        >
          {year}
        </Link>
      ))}
    </nav>
  );
}

function YearTotal({ year }: { year: InsightsYear }) {
  const change =
    year.previousRuntimeMinutes === null ? null : year.runtimeMinutes - year.previousRuntimeMinutes;

  return (
    <div className="rounded-2xl bg-surface p-4">
      <p className="tabnum text-[32px] font-bold leading-[1.1]">{formatHours(year.runtimeMinutes)}</p>
      {change !== null && (
        <p className="tabnum mt-1 text-[13px] leading-[1.4] text-text-2">
          {change < 0 ? "-" : "+"}
          {formatHours(Math.abs(change))} vs {year.year - 1}
          {year.isCurrent ? " at this date" : ""}
        </p>
      )}
    </div>
  );
}

function Favourites({ titles }: { titles: InsightsTitle[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {titles.map((title) => (
        <div key={title.mediaId}>
          <PosterCard
            movieId={title.mediaId}
            title={title.title}
            posterPath={title.posterPath}
            href={titleHref(title)}
          />
          {title.rating !== null && (
            <p className="tabnum mt-1 flex items-center justify-center gap-1 text-[13px] text-text-2">
              <Heart aria-label="Rated" className="h-3 w-3 fill-current" />
              {Math.round(title.rating)}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function CompanionRows({ totals }: { totals: NonNullable<InsightsYear["companion"]> }) {
  const { fastestSeason, longestDay } = totals;

  return (
    <InsightRows>
      <InsightRow
        value={`${totals.titleCount} · ${formatHours(totals.runtimeMinutes)}`}
        description="titles and time together"
      />
      {totals.topWeekday && (
        <InsightRow value={totals.topWeekday} description="day you watch together most" />
      )}
      {longestDay && (
        <InsightRow
          value={shortDate(longestDay.date)}
          description={`longest day, ${formatRuntime(longestDay.runtimeMinutes)}`}
        />
      )}
      {fastestSeason && (
        <InsightRow
          value={`${fastestSeason.days} ${fastestSeason.days === 1 ? "day" : "days"}`}
          description={`fastest season, ${fastestSeason.title} S${fastestSeason.seasonNumber}`}
        />
      )}
    </InsightRows>
  );
}

function shortDate(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(iso),
  );
}

function OnThisDay({
  companion,
  title,
}: {
  companion: string;
  title: NonNullable<Insights["onThisDay"]>;
}) {
  return (
    <Link
      href={titleHref(title)}
      className="flex items-center gap-3 rounded-2xl bg-surface p-4 active:opacity-70"
    >
      <span className="flex aspect-[2/3] w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-muted">
        {title.posterPath ? (
          <Image alt="" className="h-full w-full object-cover" {...tmdbImage(title.posterPath, "gridPoster")} />
        ) : (
          <Film aria-hidden="true" className="h-5 w-5 text-text-faint" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[17px] font-semibold leading-[1.3]">{title.title}</span>
        <span className="tabnum flex items-center gap-1 text-[13px] leading-[1.4] text-text-2">
          {title.year}
          {title.withCompanion ? ` · with ${companion}` : ""}
          {title.rating !== null && (
            <>
              {" · "}
              <Heart aria-label="Rated" className="h-3 w-3 fill-current" />
              {Math.round(title.rating)}
            </>
          )}
        </span>
      </span>
    </Link>
  );
}
