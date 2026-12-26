import type { Metadata } from "next";
import { Film, Heart } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { getCompanionTagName, getInsightsPageData } from "@/lib/db/queries";
import type { Insights, InsightsTitle, InsightsYear, LibraryStats } from "@/lib/db/types";
import { PosterCard } from "@/components/movie/poster-card";
import { SettingsSheet } from "@/components/settings/settings-sheet";
import { InsightRow, InsightRows } from "@/components/ui/insight-row";
import { PageHeader, Section, SectionHeader, SectionScrollBleed } from "@/components/ui/section";
import { companionLabel, formatDaysHours, formatRuntime } from "@/lib/media/format";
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
          <AllTime stats={stats} />

          {insights.year ? (
            <>
              <Section>
                <YearBars years={insights.years} selected={insights.year.year} />
                <YearCard year={insights.year} />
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
                  <CompanionRows totals={insights.year.companion} year={insights.year.year} />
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
  const parts = [
    {
      color: "bg-[var(--chart-blue)]",
      minutes: stats.movieRuntimeMinutes,
      label: `${stats.movieCount} ${stats.movieCount === 1 ? "movie" : "movies"}`,
    },
    {
      color: "bg-[var(--chart-purple)]",
      minutes: stats.showRuntimeMinutes,
      label: `${stats.showCount} ${stats.showCount === 1 ? "show" : "shows"}`,
    },
  ];

  return (
    <section className="space-y-2">
      <p className="tabnum text-[17px] font-semibold leading-[1.4]">
        {formatRuntime(stats.movieRuntimeMinutes + stats.showRuntimeMinutes)}{" "}
        <span className="font-normal text-text-2">watched all-time</span>
      </p>
      <div aria-hidden="true" className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-surface-muted">
        {parts.map((part) => (
          <span key={part.color} className={part.color} style={{ flexGrow: part.minutes }} />
        ))}
      </div>
      <ul className="flex flex-wrap justify-between gap-x-3 gap-y-1">
        {parts.map((part) => (
          <li key={part.color} className="tabnum flex items-center gap-1.5 text-[13px] text-text-2">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${part.color}`} />
            {part.label}, {formatRuntime(part.minutes)}
          </li>
        ))}
      </ul>
    </section>
  );
}

// One bar per year, newest first; tapping a bar picks the year.
function YearBars({ years, selected }: { years: Insights["years"]; selected: number }) {
  const most = Math.max(1, ...years.map((item) => item.runtimeMinutes));

  return (
    <SectionScrollBleed>
      <nav aria-label="Year" className="flex items-end gap-2">
        {years.map(({ year, runtimeMinutes }) => {
          const isSelected = year === selected;

          return (
            <Link
              key={year}
              href={`/insights?year=${year}`}
              replace
              scroll={false}
              aria-current={isSelected ? "page" : undefined}
              className={[
                "tabnum flex min-w-16 flex-1 flex-col items-center gap-1 text-[11px] active:opacity-70",
                isSelected ? "font-semibold text-foreground" : "text-text-2",
              ].join(" ")}
            >
              <span className="whitespace-nowrap">{formatDaysHours(runtimeMinutes)}</span>
              <span
                aria-hidden="true"
                className={`w-full rounded-lg ${isSelected ? "bg-accent" : "bg-surface-muted"}`}
                style={{ height: Math.max(8, Math.round((runtimeMinutes / most) * 72)) }}
              />
              <span>{year}</span>
            </Link>
          );
        })}
      </nav>
    </SectionScrollBleed>
  );
}

function YearCard({ year }: { year: InsightsYear }) {
  const change =
    year.previousRuntimeMinutes === null ? 0 : year.runtimeMinutes - year.previousRuntimeMinutes;

  return (
    <div className="relative h-[180px] overflow-hidden rounded-2xl bg-surface-muted">
      {year.backdropPath && (
        <Image
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover"
          {...tmdbImage(year.backdropPath, "heroBackdrop")}
        />
      )}
      <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/85 via-black/45 to-transparent p-4 text-white">
        <p className="tabnum text-[32px] font-bold leading-[1.1]">
          {formatDaysHours(year.runtimeMinutes)}
        </p>
        <p className="tabnum mt-1 text-[13px] leading-[1.4] text-white/75">
          watched in {year.year}
          {Math.abs(change) >= 30
            ? ` · ${arrow(change)} ${formatDaysHours(Math.abs(change))} vs ${year.year - 1}`
            : ""}
        </p>
      </div>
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

function CompanionRows({
  totals,
  year,
}: {
  totals: NonNullable<InsightsYear["companion"]>;
  year: number;
}) {
  const { biggestMonth, longestMovie, longestStreak, oldestTitle, tmdbGap, topShow } = totals;
  const timeChange =
    totals.previousRuntimeMinutes === null
      ? 0
      : totals.runtimeMinutes - totals.previousRuntimeMinutes;
  const dayChange = totals.previousDays === null ? 0 : totals.days - totals.previousDays;

  return (
    <InsightRows>
      <InsightRow
        value={formatDaysHours(totals.runtimeMinutes)}
        description={
          Math.abs(timeChange) >= 30
            ? `screen time, ${arrow(timeChange)} ${formatDaysHours(Math.abs(timeChange))} vs ${year - 1}`
            : "screen time"
        }
      />
      {totals.days > 0 && (
        <InsightRow
          value={`${totals.days} of ${totals.elapsedDays}`}
          description={
            dayChange !== 0
              ? `days watched, ${arrow(dayChange)} ${Math.abs(dayChange)} vs ${year - 1}`
              : "days watched"
          }
        />
      )}
      {totals.sharePercent !== null && (
        <InsightRow value={`${totals.sharePercent}%`} description="watched together" />
      )}
      {biggestMonth && (
        <InsightRow
          value={monthName(biggestMonth.month)}
          description={`biggest month, ${formatDaysHours(biggestMonth.runtimeMinutes)}`}
        />
      )}
      {longestStreak && <InsightRow value={`${longestStreak} days`} description="longest streak" />}
      {topShow && (
        <InsightRow
          value={topShow.title}
          description={`top show, ${formatDaysHours(topShow.runtimeMinutes)}`}
        />
      )}
      {longestMovie && (
        <InsightRow
          value={longestMovie.title}
          description={`longest, ${formatRuntime(longestMovie.runtimeMinutes)}`}
        />
      )}
      {oldestTitle && (
        <InsightRow value={oldestTitle.title} description={`oldest, ${oldestTitle.releaseYear}`} />
      )}
      {tmdbGap && (
        <InsightRow
          value={tmdbGap.title}
          description={`you ${Math.round(tmdbGap.rating)}, TMDB ${tmdbGap.tmdbRating.toFixed(1)}`}
        />
      )}
      {totals.firstTitle && <InsightRow value={totals.firstTitle} description={`first of ${year}`} />}
    </InsightRows>
  );
}

function arrow(change: number) {
  return change < 0 ? "↓" : "↑";
}

function monthName(month: number) {
  return new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, month, 1)),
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
