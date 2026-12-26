"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { Insights } from "@/lib/db/types";
import { SectionScrollBleed } from "@/components/ui/section";
import { formatDaysHours } from "@/lib/media/format";

// About as many columns as a phone shows before any scrolling.
const firstScreenCount = 5;

// One bar per year, newest first; tapping a bar picks the year. Heights are relative to the tallest
// year currently on screen, so one very large old year does not flatten the recent ones.
export function YearBars({ years, selected }: { years: Insights["years"]; selected: number }) {
  const navRef = useRef<HTMLElement>(null);
  const [most, setMost] = useState(() => tallest(years.slice(0, firstScreenCount)));

  useEffect(() => {
    const nav = navRef.current;
    const scroller = nav?.parentElement;
    if (!nav || !scroller) return;

    // A column is on screen when its middle is.
    function measure() {
      const box = scroller!.getBoundingClientRect();
      const columns = Array.from(nav!.children);
      const seen = years.filter((_, index) => {
        const rect = columns[index]?.getBoundingClientRect();
        if (!rect) return false;
        const middle = rect.left + rect.width / 2;
        return middle > box.left && middle < box.right;
      });
      if (seen.length > 0) setMost(tallest(seen));
    }

    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      scroller.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [years]);

  return (
    <SectionScrollBleed>
      {/* The fixed height keeps the page still while the bars rescale. */}
      <nav ref={navRef} aria-label="Year" className="flex h-28 items-end gap-2">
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
                className={`w-full rounded-lg transition-[height] duration-200 ${isSelected ? "bg-accent" : "bg-surface-muted"}`}
                style={{ height: Math.max(8, Math.round(Math.min(1, runtimeMinutes / most) * 72)) }}
              />
              <span>{year}</span>
            </Link>
          );
        })}
      </nav>
    </SectionScrollBleed>
  );
}

function tallest(years: Insights["years"]) {
  return Math.max(1, ...years.map((item) => item.runtimeMinutes));
}
