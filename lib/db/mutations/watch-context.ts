import "server-only";

import { requireUser } from "@/lib/auth/server";
import { throwDatabaseError } from "@/lib/db/errors";
import { validateUuid } from "@/lib/db/validation";
import {
  emptyWatchContext,
  toWatchContext,
  watchPlaces,
  type WatchContext,
} from "@/lib/media/watch-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function updateWatchContext(ids: string[], context: WatchContext) {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const watchIds = ids.map((id) => validateUuid(id, "watchActivityId"));
  const place = watchPlaces.find((value) => value === context.place) ?? null;

  const { error } = await supabase
    .from("media_watch_activity")
    .update({ with_companion: context.withCompanion === true, place })
    .eq("user_id", user.id)
    .in("id", watchIds);

  if (error) {
    throwDatabaseError("Failed to save watch details.", error);
  }
}

/**
 * Context of the show's latest watch that has any. Blank watches are skipped so a
 * plain copy pulled from Trakt does not reset the prefill.
 */
export async function latestShowWatchContext(mediaId: string): Promise<WatchContext> {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("media_watch_activity")
    .select("with_companion, place")
    .eq("user_id", user.id)
    .eq("media_id", mediaId)
    .or("with_companion.eq.true,place.not.is.null")
    .order("watched_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throwDatabaseError("Failed to load previous watch details.", error);
  }

  return data ? toWatchContext(data) : emptyWatchContext;
}

/** Marks every watch of the given titles. Titles with no watch are left alone. */
export async function setCompanionForMedia(mediaIds: string[], withCompanion: boolean) {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const ids = mediaIds.map((id) => validateUuid(id, "mediaId"));

  const { error } = await supabase
    .from("media_watch_activity")
    .update({ with_companion: withCompanion })
    .eq("user_id", user.id)
    .in("media_id", ids);

  if (error) {
    throwDatabaseError("Failed to save watch details.", error);
  }
}
