"use client";

import { ChevronDown, Clapperboard, House, Plane, UserRound } from "lucide-react";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";

import { saveWatchContextAction } from "@/app/(shell)/watch-context-actions";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { SheetSectionHeader } from "@/components/ui/section";
import {
  emptyWatchContext,
  toWatchContext,
  watchContextParts,
  watchPlaceLabels,
  watchPlaces,
  type WatchContext,
  type WatchContextTarget,
  type WatchPlace,
} from "@/lib/media/watch-context";

type Sheet = { target: WatchContextTarget; title: string; detail: string };

const placeIcons = { home: House, theatre: Clapperboard, flight: Plane };

const Context = createContext<{
  companion: string;
  open: (target: WatchContextTarget | null, title: string, detail: string) => void;
} | null>(null);

export function useWatchContext() {
  const value = useContext(Context);
  if (!value) throw new Error("useWatchContext needs WatchContextProvider");
  return value;
}

/** Lives in the shell so the card survives the page that opened it re-rendering. */
export function WatchContextProvider({
  children,
  companion,
}: {
  children: ReactNode;
  companion: string;
}) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function open(target: WatchContextTarget | null, title: string, detail: string) {
    if (!target) return;
    setError(null);
    setSheet({ target, title, detail });
  }

  function save(next: WatchContext) {
    if (!sheet) return;
    const previous = sheet;
    setError(null);
    setSheet({ ...sheet, target: { ...sheet.target, ...next } });
    startTransition(async () => {
      try {
        await saveWatchContextAction(sheet.target, next);
      } catch {
        setSheet((current) => (current ? previous : null));
        setError("Not saved. Try again.");
      }
    });
  }

  return (
    <Context.Provider value={{ companion, open }}>
      {children}
      {sheet ? (
        <BottomSheet ariaLabel="Watch details" dismissButtonLabel="Close" onClose={() => setSheet(null)}>
          <p className="pr-8 text-[22px] font-bold leading-[1.2] text-foreground">{sheet.title}</p>
          <p className="mt-1 text-[15px] text-text-2">{sheet.detail}</p>

          <button
            aria-checked={sheet.target.withCompanion}
            className="mt-4 flex min-h-14 w-full items-center gap-3 border-y border-divider text-left"
            onClick={() =>
              save({ place: sheet.target.place, withCompanion: !sheet.target.withCompanion })
            }
            role="switch"
            type="button"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-text-2">
              <UserRound aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <span className="flex-1 text-[15px] text-foreground">With {companion}</span>
            <span
              className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${
                sheet.target.withCompanion ? "bg-accent" : "bg-surface-muted"
              }`}
            >
              <span
                className={`absolute left-[2px] top-[2px] size-[27px] rounded-full bg-white transition-transform ${
                  sheet.target.withCompanion ? "translate-x-5" : ""
                }`}
              />
            </span>
          </button>

          <SheetSectionHeader className="pt-4">Where</SheetSectionHeader>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-muted p-1">
            {watchPlaces.map((place) => {
              const Icon = placeIcons[place];
              const active = sheet.target.place === place;
              return (
                <button
                  aria-pressed={active}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[15px] active:opacity-70 ${
                    active ? "bg-accent/15 font-semibold text-accent" : "text-text-2"
                  }`}
                  key={place}
                  onClick={() =>
                    save({
                      place: active ? null : place,
                      withCompanion: sheet.target.withCompanion,
                    })
                  }
                  type="button"
                >
                  <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
                  {watchPlaceLabels[place]}
                </button>
              );
            })}
          </div>
          {error ? <p className="mt-3 text-[13px] text-unsynced">{error}</p> : null}

          <button
            className="mt-5 flex h-[50px] w-full items-center justify-center rounded-xl bg-accent text-[15px] font-semibold text-black active:opacity-70"
            onClick={() => setSheet(null)}
            type="button"
          >
            Done
          </button>
        </BottomSheet>
      ) : null}
    </Context.Provider>
  );
}

type ContextRow = { with_companion: boolean; place: WatchPlace | null };

/** "With Amele at Home" for a movie watch; tap to edit. */
export function WatchContextLine({
  detail,
  title,
  watch,
}: {
  detail: string;
  title: string;
  watch: ContextRow & { id: string };
}) {
  return (
    <ContextButton
      context={toWatchContext(watch)}
      detail={detail}
      target={{ ids: [watch.id] }}
      title={title}
    />
  );
}

/** A show has one companion and place, shared by all its episodes' watches. */
export function ShowContextLine({
  showId,
  title,
  watches,
}: {
  showId: string;
  title: string;
  watches: Array<ContextRow & { watched_at: string }>;
}) {
  if (watches.length === 0) return null;

  const latest = watches
    .filter((watch) => watch.with_companion || watch.place)
    .sort((left, right) => Date.parse(right.watched_at) - Date.parse(left.watched_at))[0];

  return (
    <ContextButton
      context={latest ? toWatchContext(latest) : emptyWatchContext}
      detail="All episodes"
      target={{ ids: [], showId }}
      title={title}
    />
  );
}

function ContextButton({
  context,
  detail,
  target,
  title,
}: {
  context: WatchContext;
  detail: string;
  target: { ids: string[]; showId?: string };
  title: string;
}) {
  const { companion, open } = useWatchContext();
  const parts = watchContextParts(context, companion);

  return (
    <button
      className="flex min-h-11 items-center gap-1 text-left text-[13px] text-text-faint active:opacity-70"
      onClick={() => open({ ...target, ...context }, title, detail)}
      type="button"
    >
      {parts.length === 0
        ? "Add who and where"
        : parts.map(([connector, value]) => (
            <span key={value}>
              {connector} <span className="font-semibold text-accent">{value}</span>
            </span>
          ))}
      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-muted" strokeWidth={2} />
    </button>
  );
}
