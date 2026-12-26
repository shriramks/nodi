"use client";

import { ChevronDown } from "lucide-react";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";

import { saveWatchContextAction } from "@/app/(shell)/watch-context-actions";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { SheetSectionHeader } from "@/components/ui/section";
import {
  toWatchContext,
  watchContextParts,
  watchPlaceLabels,
  watchPlaces,
  type WatchContext,
  type WatchContextTarget,
  type WatchPlace,
} from "@/lib/media/watch-context";

type Sheet = { target: WatchContextTarget; subtitle: string };

const Context = createContext<{
  companion: string;
  open: (target: WatchContextTarget | null, subtitle: string) => void;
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

  function open(target: WatchContextTarget | null, subtitle: string) {
    if (!target) return;
    setError(null);
    setSheet({ target, subtitle });
  }

  function save(next: WatchContext) {
    if (!sheet) return;
    const previous = sheet;
    setError(null);
    setSheet({ ...sheet, target: { ...sheet.target, ...next } });
    startTransition(async () => {
      try {
        await saveWatchContextAction(sheet.target.ids, next);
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
          <p className="text-[17px] font-semibold text-foreground">Watched</p>
          <p className="mb-4 mt-1 text-[13px] text-text-2">{sheet.subtitle}</p>

          <SheetSectionHeader>With</SheetSectionHeader>
          <div className="flex gap-1.5 pb-4">
            <Chip
              active={sheet.target.withCompanion}
              label={companion}
              onClick={() =>
                save({ place: sheet.target.place, withCompanion: !sheet.target.withCompanion })
              }
            />
          </div>

          <SheetSectionHeader>Where</SheetSectionHeader>
          <div className="flex gap-1.5">
            {watchPlaces.map((place) => (
              <Chip
                active={sheet.target.place === place}
                key={place}
                label={watchPlaceLabels[place]}
                onClick={() =>
                  save({
                    place: sheet.target.place === place ? null : place,
                    withCompanion: sheet.target.withCompanion,
                  })
                }
              />
            ))}
          </div>

          {error ? <p className="mt-3 text-[13px] text-unsynced">{error}</p> : null}
        </BottomSheet>
      ) : null}
    </Context.Provider>
  );
}

function Chip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      aria-pressed={active}
      className={`flex h-9 items-center rounded-full px-3.5 text-[15px] active:opacity-70 ${
        active
          ? "bg-accent/15 font-semibold text-accent"
          : "border border-border bg-surface text-text-2"
      }`}
      onClick={onClick}
      type="button"
    >
      {label}
    </button>
  );
}

/** "With Amele at Home" for one watch; tap to edit. */
export function WatchContextLine({
  subtitle,
  watch,
}: {
  subtitle: string;
  watch: { id: string; with_companion: boolean; place: WatchPlace | null };
}) {
  const { companion, open } = useWatchContext();
  const context = toWatchContext(watch);
  const parts = watchContextParts(context, companion);

  return (
    <button
      className="flex min-h-11 items-center gap-1 text-left text-[13px] text-text-faint active:opacity-70"
      onClick={() => open({ ids: [watch.id], ...context }, subtitle)}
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
