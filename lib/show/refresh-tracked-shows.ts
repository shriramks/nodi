import "server-only";

import { requireUser } from "@/lib/auth/server";
import { throwDatabaseError } from "@/lib/db/errors";
import { ingestTmdbShow, refreshShowCompletionStateIfTracked } from "@/lib/db/mutations";
import {
  getTmdbTvDetailsWithAuth,
  getTmdbTvSeasonDetailsWithAuth,
  loadTmdbAuthForCurrentUser,
} from "@/lib/providers/tmdb/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const staleMs = 24 * 60 * 60 * 1000;
const parallel = 4;
// Leaves room under the route's 60s limit; the rest are picked up on the next visit.
const budgetMs = 45_000;
const pageSize = 1000;

/**
 * Checks TMDB for new episodes of every followed show (watching or done, not archived) not
 * checked in the last day, so new seasons reach Up Next without opening the show.
 */
export async function refreshTrackedShows() {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const startedAt = Date.now();
  const stale: Array<{ id: string; updatedAt: string }> = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("user_media")
      .select("media_id, media_items!inner(type, metadata_updated_at)")
      .eq("user_id", user.id)
      .in("status", ["watching", "done"])
      .eq("media_items.type", "show")
      .lt("media_items.metadata_updated_at", new Date(startedAt - staleMs).toISOString())
      .order("media_id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throwDatabaseError("Failed to load followed shows.", error);

    const page = (data ?? []) as unknown as Array<{
      media_id: string;
      media_items: { metadata_updated_at: string };
    }>;
    stale.push(...page.map((row) => ({ id: row.media_id, updatedAt: row.media_items.metadata_updated_at })));
    if (page.length < pageSize) break;
  }

  if (stale.length === 0) return { refreshed: 0 };

  stale.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const auth = await loadTmdbAuthForCurrentUser();
  let refreshed = 0;
  let next = 0;

  async function refresh(showId: string) {
    const [mapping, local] = await Promise.all([
      supabase
        .from("media_provider_mappings")
        .select("provider_id")
        .eq("media_id", showId)
        .eq("provider", "tmdb")
        .eq("provider_media_type", "show")
        .maybeSingle(),
      supabase.from("episodes").select("season_number").eq("show_id", showId).limit(pageSize),
    ]);
    const error = mapping.error ?? local.error;
    if (error) throwDatabaseError("Failed to load show for refresh.", error);

    const tmdbId = Number(mapping.data?.provider_id);
    if (!Number.isInteger(tmdbId) || tmdbId < 1) return;

    const counts = new Map<number, number>();
    for (const episode of local.data ?? []) {
      counts.set(episode.season_number, (counts.get(episode.season_number) ?? 0) + 1);
    }

    const detail = await getTmdbTvDetailsWithAuth(auth, tmdbId);
    const seasons = (detail.seasons ?? []).filter(
      (season) => season.season_number >= 0 && (season.episode_count ?? 0) > 0,
    );
    const latest = Math.max(0, ...seasons.map((season) => season.season_number));
    // Only the latest season and seasons with missing episodes can have anything new.
    const wanted = seasons.filter(
      (season) =>
        season.season_number === latest ||
        (counts.get(season.season_number) ?? 0) < (season.episode_count ?? 0),
    );

    await ingestTmdbShow(
      detail,
      await Promise.all(
        wanted.map((season) => getTmdbTvSeasonDetailsWithAuth(auth, tmdbId, season.season_number)),
      ),
    );
    await refreshShowCompletionStateIfTracked(showId);
    refreshed += 1;
  }

  async function worker() {
    while (next < stale.length && Date.now() - startedAt < budgetMs) {
      const { id } = stale[next++];
      // One show failing (removed from TMDB, say) must not stop the rest.
      await refresh(id).catch((error) => console.error("[refreshTrackedShows] failed", { id, error }));
    }
  }

  await Promise.all(Array.from({ length: parallel }, worker));
  return { refreshed };
}
