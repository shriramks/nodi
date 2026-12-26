import "server-only";

import { requireUser } from "@/lib/auth/server";
import { getCompanionTagName } from "@/lib/db/queries/stats";
import { throwDatabaseError } from "@/lib/db/errors";
import { companionLabel } from "@/lib/media/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  addTraktListItems,
  createTraktList,
  listTraktListMovieItemsPage,
  listTraktListShowItemsPage,
  listTraktUserListsPage,
  removeTraktListItems,
  type TraktAuth,
  type TraktSyncRequest,
} from "./client";
import {
  planListChanges,
  wantedListItems,
  type ContextWatch,
  type ListKey,
} from "./context-list-plan";
import { loadTraktSyncCredentials } from "./credentials";

export type ContextListMode = "preview" | "test" | "apply";

export type ContextListResult = {
  name: string;
  exists: boolean;
  onList: number;
  add: number;
  remove: number;
  notFound: number;
};

const testListName = "Home";
const pageSize = 100;
const dbPageSize = 1000;
// Trakt allows about one write per second.
const writeGapMs = 1100;

export async function syncContextLists(
  mode: ContextListMode,
  origin: string,
): Promise<ContextListResult[]> {
  const user = await requireUser();
  const auth = await loadTraktSyncCredentials(user.id, origin);
  const companion = companionLabel(getCompanionTagName());
  const watches = await loadContextWatches(user.id);
  const watched = new Set(watches.map((watch) => watch.key));
  const wanted = wantedListItems(watches, companion);
  const lists = await listAllLists(auth);
  const results: ContextListResult[] = [];

  for (const [name, wantedKeys] of wanted) {
    if (mode === "test" && name !== testListName) continue;

    const found = lists.find((list) => list.name.trim().toLowerCase() === name.toLowerCase());
    let listId = found?.ids.trakt ?? found?.ids.slug ?? null;
    const onList = listId === null ? new Set<ListKey>() : await loadListKeys(auth, listId);
    const plan = planListChanges(wantedKeys, onList, watched);

    if (mode === "test") {
      plan.add = plan.add.slice(0, 1);
      plan.remove = [];
    }

    let notFound = 0;

    if (mode !== "preview" && (plan.add.length > 0 || plan.remove.length > 0)) {
      if (listId === null) {
        await pause();
        const created = await createTraktList(auth, name);
        listId = created.ids.trakt ?? created.ids.slug ?? null;
      }

      if (listId !== null && plan.add.length > 0) {
        await pause();
        const response = await addTraktListItems(auth, listId, toRequest(plan.add));
        notFound =
          (response.not_found?.movies?.length ?? 0) + (response.not_found?.shows?.length ?? 0);
      }

      if (listId !== null && plan.remove.length > 0) {
        await pause();
        await removeTraktListItems(auth, listId, toRequest(plan.remove));
      }
    }

    results.push({
      name,
      exists: Boolean(found),
      onList: onList.size,
      add: plan.add.length,
      remove: plan.remove.length,
      notFound,
    });
  }

  return results;
}

function pause() {
  return new Promise((resolve) => setTimeout(resolve, writeGapMs));
}

function toRequest(keys: ListKey[]): TraktSyncRequest {
  const ids = (type: "movie" | "show") =>
    keys
      .filter((key) => key.startsWith(`${type}:`))
      .map((key) => ({ ids: { tmdb: Number(key.slice(type.length + 1)) } }));

  return { movies: ids("movie"), shows: ids("show") };
}

async function listAllLists(auth: TraktAuth) {
  const lists = [];

  for (let page = 1; ; page += 1) {
    const { items, pagination } = await listTraktUserListsPage(auth, { page, limit: pageSize });
    lists.push(...items);
    if (page >= (pagination.pageCount ?? 1)) return lists;
  }
}

async function loadListKeys(auth: TraktAuth, listId: number | string) {
  const keys = new Set<ListKey>();

  for (let page = 1; ; page += 1) {
    const { items, pagination } = await listTraktListMovieItemsPage(auth, {
      listId,
      page,
      limit: pageSize,
    });
    for (const item of items) {
      if (item.movie?.ids.tmdb) keys.add(`movie:${item.movie.ids.tmdb}`);
    }
    if (page >= (pagination.pageCount ?? 1)) break;
  }

  for (let page = 1; ; page += 1) {
    const { items, pagination } = await listTraktListShowItemsPage(auth, {
      listId,
      page,
      limit: pageSize,
    });
    for (const item of items) {
      if (item.show?.ids.tmdb) keys.add(`show:${item.show.ids.tmdb}`);
    }
    if (page >= (pagination.pageCount ?? 1)) return keys;
  }
}

async function loadContextWatches(userId: string): Promise<ContextWatch[]> {
  const supabase = await createSupabaseServerClient();
  const rows: Array<{ media_id: string; with_companion: boolean; place: ContextWatch["place"] }> =
    [];

  for (let offset = 0; ; offset += dbPageSize) {
    const { data, error } = await supabase
      .from("media_watch_activity")
      .select("media_id, with_companion, place")
      .eq("user_id", userId)
      .order("id", { ascending: true })
      .range(offset, offset + dbPageSize - 1);

    if (error) throwDatabaseError("Failed to load watches for Trakt lists.", error);
    rows.push(...(data ?? []));
    if ((data ?? []).length < dbPageSize) break;
  }

  const mediaIds = [...new Set(rows.map((row) => row.media_id))];
  const keys = new Map<string, ListKey>();

  for (let start = 0; start < mediaIds.length; start += pageSize) {
    const { data, error } = await supabase
      .from("media_provider_mappings")
      .select("media_id, provider_media_type, provider_id")
      .eq("provider", "tmdb")
      .in("provider_media_type", ["movie", "show"])
      .in("media_id", mediaIds.slice(start, start + pageSize));

    if (error) throwDatabaseError("Failed to load TMDB ids for Trakt lists.", error);

    for (const mapping of data ?? []) {
      const tmdbId = Number(mapping.provider_id);
      if (mapping.media_id && Number.isInteger(tmdbId)) {
        keys.set(mapping.media_id, `${mapping.provider_media_type as "movie" | "show"}:${tmdbId}`);
      }
    }
  }

  return rows.flatMap((row) => {
    const key = keys.get(row.media_id);
    return key ? [{ key, withCompanion: row.with_companion, place: row.place }] : [];
  });
}
