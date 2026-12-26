import "server-only";

import { requireUser } from "@/lib/auth/server";
import { throwDatabaseError } from "@/lib/db/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { addTraktDroppedShows, removeTraktDroppedShows } from "./client";
import { loadTraktSyncCredentials } from "./credentials";

const chunkSize = 100;

type ShowRef = { mediaId: string; tmdbId: number };

/**
 * Mirrors Archive to Trakt's dropped list: adds newly archived shows and removes the ones Nodi
 * added that are no longer archived. Shows dropped on Trakt itself are left alone.
 */
export async function syncDroppedShows(origin: string) {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const [toDrop, toRestore] = await Promise.all([
    supabase
      .from("user_media")
      .select("media_id, media_items!inner(type)")
      .eq("user_id", user.id)
      .eq("media_items.type", "show")
      .eq("status", "stopped")
      .is("trakt_dropped_at", null),
    supabase
      .from("user_media")
      .select("media_id")
      .eq("user_id", user.id)
      .neq("status", "stopped")
      .not("trakt_dropped_at", "is", null),
  ]);
  const error = toDrop.error ?? toRestore.error;
  if (error) throwDatabaseError("Failed to load archived shows.", error);

  const drop = (toDrop.data ?? []).map((row) => row.media_id);
  const restore = (toRestore.data ?? []).map((row) => row.media_id);
  if (drop.length === 0 && restore.length === 0) return;

  const auth = await loadTraktSyncCredentials(user.id, origin);

  async function send(mediaIds: string[], call: typeof addTraktDroppedShows, droppedAt: string | null) {
    for (let start = 0; start < mediaIds.length; start += chunkSize) {
      const shows = await loadShowRefs(mediaIds.slice(start, start + chunkSize));
      if (shows.length === 0) continue;

      const response = await call(auth, {
        shows: shows.map((show) => ({ ids: { tmdb: show.tmdbId } })),
      });
      const notFound = new Set((response.not_found?.shows ?? []).map((show) => show.ids?.tmdb));
      const sent = shows.filter((show) => !notFound.has(show.tmdbId)).map((show) => show.mediaId);
      if (sent.length === 0) continue;

      const { error: updateError } = await supabase
        .from("user_media")
        .update({ trakt_dropped_at: droppedAt })
        .eq("user_id", user.id)
        .in("media_id", sent);
      if (updateError) throwDatabaseError("Failed to record dropped shows.", updateError);
    }
  }

  await send(restore, removeTraktDroppedShows, null);
  await send(drop, addTraktDroppedShows, new Date().toISOString());
}

async function loadShowRefs(mediaIds: string[]): Promise<ShowRef[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("media_provider_mappings")
    .select("media_id, provider_id")
    .eq("provider", "tmdb")
    .eq("provider_media_type", "show")
    .in("media_id", mediaIds);

  if (error) throwDatabaseError("Failed to load TMDB ids for archived shows.", error);

  return (data ?? []).flatMap((row) => {
    const tmdbId = Number(row.provider_id);
    return row.media_id && Number.isInteger(tmdbId) ? [{ mediaId: row.media_id, tmdbId }] : [];
  });
}
