"use client";

import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";

import {
  syncContextListsAction,
  type ContextListResponse,
} from "@/app/(shell)/settings/sync/trakt/list-actions";
import type { ContextListMode } from "@/lib/providers/trakt/context-lists";

const actions: Array<{ mode: ContextListMode; label: string }> = [
  { mode: "preview", label: "Preview list changes" },
  { mode: "test", label: "Test: add one title to Home" },
  { mode: "apply", label: "Update lists" },
];

export function TraktListControls() {
  const [isPending, startTransition] = useTransition();
  const [running, setRunning] = useState<ContextListMode | null>(null);
  const [outcome, setOutcome] = useState<{ mode: ContextListMode; response: ContextListResponse } | null>(
    null,
  );

  function run(mode: ContextListMode) {
    setRunning(mode);
    setOutcome(null);
    startTransition(async () => {
      try {
        setOutcome({ mode, response: await syncContextListsAction(mode) });
      } catch {
        setOutcome({ mode, response: { ok: false, message: "Request failed. Try again." } });
      } finally {
        setRunning(null);
      }
    });
  }

  return (
    <section className="pt-8">
      <p className="pb-2 text-[11px] font-semibold uppercase tracking-wide text-text-faint">
        Watch lists
      </p>
      <div className="-mx-4 h-px bg-divider" />
      {actions.map(({ mode, label }) => (
        <div key={mode}>
          <button
            className="flex w-full items-center justify-between py-3 text-left text-[15px] font-semibold text-accent disabled:opacity-40"
            disabled={isPending}
            onClick={() => run(mode)}
            type="button"
          >
            {label}
            {running === mode ? (
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
            ) : null}
          </button>
          <div className="-mx-4 h-px bg-divider" />
        </div>
      ))}

      {outcome?.response.ok === false ? (
        <p className="pt-3 text-[13px] text-unsynced">{outcome.response.message}</p>
      ) : null}

      {outcome?.response.ok ? (
        <div className="pt-3">
          <p className="text-[13px] text-text-2">
            {outcome.mode === "preview" ? "Nothing changed yet." : "Done."}
          </p>
          {outcome.response.lists.map((list) => (
            <p className="tabnum text-[13px] leading-[1.6] text-text-2" key={list.name}>
              <span className="font-semibold text-foreground">{list.name}</span>
              {list.exists ? ` · ${list.onList} there` : " · new list"} · {list.add}{" "}
              {outcome.mode === "preview" ? "to add" : "added"} · {list.remove}{" "}
              {outcome.mode === "preview" ? "to remove" : "removed"}
              {list.notFound ? ` · ${list.notFound} not found` : ""}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
