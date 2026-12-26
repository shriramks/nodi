"use client";

import { type FormEvent, useState, useTransition } from "react";
import { Bookmark, ChevronDown, Heart, LoaderCircle, Plus, RefreshCw, X } from "lucide-react";
import { RatingOptions } from "@/components/media/rating-options";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { CollapsibleSection, SectionScrollBleed } from "@/components/ui/section";
import {
  addShowTagAction,
  attachShowTagByIdAction,
  removeShowTagAction,
  updateSeasonRatingAction,
  updateShowRatingAction,
} from "@/app/(shell)/show/actions";

type PendingAction = "library" | "wishlist";
type LocalPendingAction = PendingAction | "done" | "stopped" | "resume" | "remove";
type ShowStatus = "watching" | "done" | "stopped" | "wishlist" | null;
type ShowTag = {
  id: string;
  name: string;
};

export function RemoteShowStateActions({
  addToWishlist,
  saveToLibrary,
}: {
  addToWishlist: () => Promise<string>;
  saveToLibrary: () => Promise<string>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  function run(pendingKey: PendingAction, action: () => Promise<string>) {
    setError(null);
    setPendingAction(pendingKey);
    startTransition(async () => {
      try {
        const detailUrl = await action();
        router.push(detailUrl);
      } catch {
        setError("Something went wrong. Try again.");
      } finally {
        setPendingAction(null);
      }
    });
  }

  return (
    <ShowActionButtons
      error={error}
      isPending={isPending}
      onAddToWishlist={() => run("wishlist", addToWishlist)}
      onSaveToLibrary={() => run("library", saveToLibrary)}
      pendingAction={pendingAction}
    />
  );
}

export type RefreshResult = { ok: true } | { ok: false; message: string };

export function LocalShowStateActions({
  addToWishlist,
  hasWatches,
  markDone,
  markStopped,
  removeFromLibrary,
  resume,
  saveToLibrary,
  status,
}: {
  addToWishlist: () => Promise<void>;
  hasWatches: boolean;
  markDone: () => Promise<void>;
  markStopped: () => Promise<void>;
  removeFromLibrary: () => Promise<void>;
  resume: () => Promise<void>;
  saveToLibrary: () => Promise<void>;
  status: ShowStatus;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<LocalPendingAction | null>(null);

  function run(pendingKey: LocalPendingAction, action: () => Promise<void>) {
    setError(null);
    setPendingAction(pendingKey);
    startTransition(async () => {
      try {
        await action();
      } catch {
        setError("Something went wrong. Try again.");
      } finally {
        setPendingAction(null);
      }
    });
  }

  // | status    | left btn          | right btn    |
  // |-----------|-------------------|--------------|
  // | null      | Add to Library    | + Wishlist   |
  // | wishlist  | Add to Library    | Remove       |
  // | watching  | Mark Done         | Archive      |  plus Remove while nothing is watched
  // | done      | Resume            | Remove       |
  // | stopped   | Unarchive         | Remove       |

  type BtnSpec = { key: LocalPendingAction; label: string; style: "primary" | "secondary" | "danger" };

  const [left, right]: [BtnSpec, BtnSpec] = (() => {
    if (status === null) {
      return [
        { key: "library", label: "Add to Library", style: "primary" },
        { key: "wishlist", label: "Wishlist", style: "primary" },
      ];
    }
    if (status === "wishlist") {
      return [
        { key: "library", label: "Add to Library", style: "primary" },
        { key: "remove", label: "Remove", style: "danger" },
      ];
    }
    if (status === "watching") {
      return [
        { key: "done", label: "Mark Done", style: "primary" },
        { key: "stopped", label: "Archive", style: "secondary" },
      ];
    }
    // done or stopped
    return [
      { key: "resume", label: status === "stopped" ? "Unarchive" : "Resume", style: "primary" },
      { key: "remove", label: "Remove", style: "danger" },
    ];
  })();

  const actionFor: Record<LocalPendingAction, () => Promise<void>> = {
    library: saveToLibrary,
    wishlist: addToWishlist,
    done: markDone,
    stopped: markStopped,
    resume,
    remove: removeFromLibrary,
  };

  function renderBtn(btn: BtnSpec) {
    return (
      <button
        className={[
          "flex h-[50px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold active:opacity-70 disabled:opacity-50",
          btn.style === "primary"
            ? "bg-accent/15 text-accent"
            : btn.style === "danger"
              ? "border border-unsynced/40 text-unsynced"
              : "border border-accent/40 text-accent",
        ].join(" ")}
        disabled={isPending}
        key={btn.key}
        onClick={() => run(btn.key, actionFor[btn.key])}
        type="button"
      >
        {pendingAction === btn.key ? (
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
        ) : btn.key === "wishlist" ? (
          <Bookmark aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
        ) : null}
        {btn.label}
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-3">
        {renderBtn(left)}
        {renderBtn(right)}
        {status === "watching" && !hasWatches
          ? renderBtn({ key: "remove", label: "Remove", style: "danger" })
          : null}
      </div>
      {error ? <p className="text-[13px] text-unsynced">{error}</p> : null}
    </div>
  );
}

/**
 * Episodes link plus a quiet icon-button affordance for checking TMDB for new
 * episodes -- same treatment as the settings gear, so it costs no new visual
 * language and no extra vertical space at rest.
 */
export function EpisodesRow({
  refreshFromTmdb,
  showId,
}: {
  refreshFromTmdb?: () => Promise<RefreshResult>;
  showId: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [note, setNote] = useState<{ tone: "error"; text: string } | null>(null);

  function runRefresh() {
    if (!refreshFromTmdb) {
      return;
    }

    setNote(null);
    startTransition(async () => {
      try {
        const result = await refreshFromTmdb();
        if (!result.ok) {
          setNote({ tone: "error", text: result.message });
        }
      } catch {
        setNote({ tone: "error", text: "Couldn't check for new episodes. Try again." });
      }
    });
  }

  return (
    <div className="space-y-1.5">
      <div className="flex gap-3">
        <Link
          className="flex h-11 flex-1 items-center justify-center rounded-xl bg-surface px-4 text-[14px] font-bold text-foreground active:opacity-70"
          href={`/show/${showId}/episodes`}
        >
          Episodes
        </Link>
        {refreshFromTmdb ? (
          <button
            aria-label="Check for new episodes"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-text-2 active:opacity-70 disabled:opacity-50"
            disabled={isPending}
            onClick={runRefresh}
            type="button"
          >
            <RefreshCw
              aria-hidden="true"
              className={["h-4 w-4", isPending ? "animate-spin" : ""].join(" ")}
              strokeWidth={2.2}
            />
          </button>
        ) : null}
      </div>
      {note ? (
        <p className="text-[13px] text-unsynced">
          {note.text}{" "}
          <button
            className="font-bold underline underline-offset-2 active:opacity-70"
            onClick={runRefresh}
            type="button"
          >
            Try again
          </button>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Dismissible notice for a failed *automatic* TMDB sync (the lazy on-demand
 * path in hydrateShowEpisodesOnDemand, which otherwise fails silently) --
 * shares the RefreshResult retry action with the manual EpisodesRow button,
 * so the automatic path is also visibly recoverable. See BUG-003 / Todo #188.
 */
export function AutoSyncFailedNotice({
  refreshFromTmdb,
}: {
  refreshFromTmdb: () => Promise<RefreshResult>;
}) {
  const [isPending, startTransition] = useTransition();
  const [visible, setVisible] = useState(true);
  const [message, setMessage] = useState("Couldn't sync new episodes.");

  if (!visible) {
    return null;
  }

  function retry() {
    startTransition(async () => {
      try {
        const result = await refreshFromTmdb();
        if (result.ok) {
          setVisible(false);
        } else {
          setMessage(result.message);
        }
      } catch {
        setMessage("Couldn't sync new episodes. Try again.");
      }
    });
  }

  return (
    <div className="flex items-start gap-2 rounded-xl bg-unsynced/10 px-4 py-3">
      <p className="flex-1 text-[13px] text-unsynced">
        {message}{" "}
        <button
          className="font-bold underline underline-offset-2 active:opacity-70 disabled:opacity-50"
          disabled={isPending}
          onClick={retry}
          type="button"
        >
          {isPending ? "Retrying…" : "Try again"}
        </button>
      </p>
      <button
        aria-label="Dismiss"
        className="-m-1 shrink-0 p-1 text-unsynced/70 active:opacity-70"
        disabled={isPending}
        onClick={() => setVisible(false)}
        type="button"
      >
        <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.5} />
      </button>
    </div>
  );
}

export function ShowRatingSheet({
  currentRating,
  showId,
}: {
  currentRating: number | null;
  showId: string;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pendingRating, setPendingRating] = useState<number | "clear" | null>(null);

  function handleRate(n: number | null) {
    setError(null);
    setPendingRating(n ?? "clear");
    startTransition(async () => {
      try {
        await updateShowRatingAction(showId, n);
        setOpen(false);
      } catch {
        setError("Rating was not saved. Try again.");
      } finally {
        setPendingRating(null);
      }
    });
  }

  return (
    <>
      <button
        aria-label={currentRating !== null ? `Rating: ${currentRating}. Tap to change` : "Tap to rate"}
        className={[
          "flex items-center gap-1.5 text-[15px] active:opacity-70",
          currentRating !== null ? "text-accent" : "text-foreground",
        ].join(" ")}
        onClick={() => setOpen(true)}
        style={{ minHeight: 44 }}
        type="button"
      >
        <Heart
          aria-hidden="true"
          className={[
            "h-5 w-5 shrink-0",
            currentRating !== null ? "fill-accent/20 text-accent" : "text-text-muted",
          ].join(" ")}
          strokeWidth={1.8}
        />
        <span className="font-semibold">{currentRating !== null ? currentRating : "Rate"}</span>
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-text-muted" strokeWidth={2} />
      </button>

      {open ? (
        <BottomSheet ariaLabel="Your Rating" onClose={() => setOpen(false)}>
          <RatingOptions
            currentRating={currentRating}
            disabled={isPending}
            excludeIds={[showId]}
            onCancel={() => setOpen(false)}
            onSelect={handleRate}
            pendingRating={pendingRating}
            title="Your Rating"
          />

          {error ? <p className="mt-2 text-[13px] text-unsynced">{error}</p> : null}
        </BottomSheet>
      ) : null}
    </>
  );
}

export function SeasonRatingSheet({
  currentRating,
  seasonNumber,
  showId,
}: {
  currentRating: number | null;
  seasonNumber: number;
  showId: string;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pendingRating, setPendingRating] = useState<number | "clear" | null>(null);

  function handleRate(n: number | null) {
    setError(null);
    setPendingRating(n ?? "clear");
    startTransition(async () => {
      try {
        await updateSeasonRatingAction(showId, seasonNumber, n);
        setOpen(false);
      } catch {
        setError("Rating was not saved. Try again.");
      } finally {
        setPendingRating(null);
      }
    });
  }

  return (
    <>
      <button
        aria-label={
          currentRating !== null
            ? `Season ${seasonNumber} rating: ${currentRating}. Tap to change`
            : `Rate season ${seasonNumber}`
        }
        className={[
          "flex min-h-11 items-center gap-1 px-1 text-[15px] active:opacity-70",
          currentRating !== null ? "font-semibold text-accent" : "text-accent",
        ].join(" ")}
        onClick={() => setOpen(true)}
        type="button"
      >
        <Heart
          aria-hidden="true"
          className={["h-4 w-4 shrink-0", currentRating !== null ? "fill-accent/20" : ""].join(" ")}
          strokeWidth={1.8}
        />
        <span>{currentRating !== null ? currentRating : "Rate"}</span>
      </button>

      {open ? (
        <BottomSheet ariaLabel={`Rate Season ${seasonNumber}`} onClose={() => setOpen(false)}>
          <RatingOptions
            currentRating={currentRating}
            disabled={isPending}
            excludeIds={[showId]}
            onCancel={() => setOpen(false)}
            onSelect={handleRate}
            pendingRating={pendingRating}
            title={`Rate Season ${seasonNumber}`}
          />

          {error ? <p className="mt-2 text-[13px] text-unsynced">{error}</p> : null}
        </BottomSheet>
      ) : null}
    </>
  );
}

export function ShowTagEditor({
  allTags,
  showId,
  tags,
}: {
  allTags: ShowTag[];
  showId: string;
  tags: ShowTag[];
}) {
  const [newTagName, setNewTagName] = useState("");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [isCreatingTag, setIsCreatingTag] = useState(false);
  const showTagIds = new Set(tags.map((tag) => tag.id));
  const searchTerm = newTagName.toLowerCase().trim();
  const suggestions =
    searchTerm.length > 0
      ? allTags.filter((tag) => !showTagIds.has(tag.id) && tag.name.toLowerCase().includes(searchTerm))
      : [];

  function handleAttach(tagId: string) {
    setError(null);
    startTransition(async () => {
      try {
        await attachShowTagByIdAction(showId, tagId);
      } catch {
        setError("Tag could not be added. Try again.");
      }
    });
  }

  function handleRemove(tagId: string) {
    setError(null);
    startTransition(async () => {
      try {
        await removeShowTagAction(showId, tagId);
      } catch {
        setError("Tag could not be removed. Try again.");
      }
    });
  }

  function handleCreateNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newTagName.replace(/\s+/g, " ").trim();
    if (!name) return;
    setError(null);
    setIsCreatingTag(true);
    startTransition(async () => {
      try {
        await addShowTagAction(showId, name);
        setNewTagName("");
      } catch {
        setError("Tag could not be saved. Try again.");
      } finally {
        setIsCreatingTag(false);
      }
    });
  }

  return (
    <CollapsibleSection title="Tags">
      <div>
        {tags.length > 0 ? (
          <SectionScrollBleed className="flex gap-2 pb-3 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tags.map((tag) => (
              <button
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent/12 px-2.5 text-[13px] font-medium text-accent active:opacity-70 disabled:opacity-50"
                disabled={isPending}
                key={tag.id}
                onClick={() => handleRemove(tag.id)}
                type="button"
              >
                <span>{tag.name}</span>
                <X aria-hidden="true" className="h-3 w-3 opacity-60" strokeWidth={2.5} />
              </button>
            ))}
          </SectionScrollBleed>
        ) : null}

        {suggestions.length > 0 ? (
          <SectionScrollBleed className="flex gap-2 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {suggestions.map((tag) => (
              <button
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 text-[13px] text-text-2 active:opacity-70 disabled:opacity-50"
                disabled={isPending}
                key={tag.id}
                onClick={() => handleAttach(tag.id)}
                type="button"
              >
                <Plus aria-hidden="true" className="h-3 w-3 opacity-50" strokeWidth={2.5} />
                <span>{tag.name}</span>
              </button>
            ))}
          </SectionScrollBleed>
        ) : null}

        <form className="flex items-center gap-1 border-t border-divider py-2" onSubmit={handleCreateNew}>
          <input
            aria-label="New tag name"
            className="min-w-0 flex-1 bg-transparent py-2 text-[16px] text-foreground outline-none placeholder:text-text-muted"
            maxLength={80}
            onChange={(event) => setNewTagName(event.target.value)}
            placeholder="New tag..."
            value={newTagName}
          />
          <button
            aria-label="Add tag"
            className="flex shrink-0 items-center justify-end gap-1.5 text-[15px] font-semibold text-accent disabled:opacity-40 active:opacity-60"
            disabled={isPending || newTagName.trim().length === 0}
            style={{ minHeight: 44, minWidth: 44 }}
            type="submit"
          >
            {isCreatingTag ? (
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
            ) : null}
            Add
          </button>
        </form>

        {error ? <p className="pt-1 text-[13px] text-unsynced">{error}</p> : null}
      </div>
    </CollapsibleSection>
  );
}

function ShowActionButtons({
  error,
  isPending,
  onAddToWishlist,
  onSaveToLibrary,
  pendingAction,
}: {
  error: string | null;
  isPending: boolean;
  onAddToWishlist: () => void;
  onSaveToLibrary: () => void;
  pendingAction: PendingAction | null;
}) {
  return (
    <div className="space-y-2">
      <div className="flex gap-3">
        <button
          className="flex h-[50px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent/15 px-4 text-[15px] font-semibold text-accent active:opacity-70 disabled:opacity-50"
          disabled={isPending}
          onClick={onSaveToLibrary}
          type="button"
        >
          {pendingAction === "library" ? (
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
          ) : null}
          Add to Library
        </button>

        <button
          className="flex h-[50px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent/15 px-4 text-[15px] font-semibold text-accent active:opacity-70 disabled:opacity-50"
          disabled={isPending}
          onClick={onAddToWishlist}
          type="button"
        >
          {pendingAction === "wishlist" ? (
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" strokeWidth={2.2} />
          ) : (
            <Bookmark aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
          )}
          Wishlist
        </button>
      </div>

      {error ? <p className="text-[13px] text-unsynced">{error}</p> : null}
    </div>
  );
}
