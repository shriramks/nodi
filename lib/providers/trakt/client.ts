import "server-only";

import { isAppError } from "@/lib/errors";
import { parseJsonResponse } from "@/lib/fetch";

const traktBaseUrl = "https://api.trakt.tv";
const traktWebBaseUrl = "https://trakt.tv";
const traktApiVersion = "2";
const traktUserAgent = "Nodi/0.1 (+https://movienodi.vercel.app)";

export type TraktMovieIds = {
  trakt?: number | null;
  slug?: string | null;
  imdb?: string | null;
  tmdb?: number | null;
};

export type TraktShowIds = TraktMovieIds & {
  tvdb?: number | null;
};

export type TraktEpisodeIds = {
  trakt?: number | null;
  tvdb?: number | null;
  imdb?: string | null;
  tmdb?: number | null;
};

export type TraktMovie = {
  title?: string;
  year?: number | null;
  ids: TraktMovieIds;
};

export type TraktShow = {
  title?: string;
  year?: number | null;
  ids: TraktShowIds;
};

export type TraktEpisode = {
  season?: number | null;
  number?: number | null;
  title?: string | null;
  ids?: TraktEpisodeIds;
};

export type TraktHistoryMovie = {
  id: number;
  watched_at: string;
  action?: string;
  type?: "movie";
  movie: TraktMovie;
};

export type TraktHistoryEpisode = {
  id: number;
  watched_at: string;
  action?: string;
  type?: "episode";
  episode: TraktEpisode;
  show: TraktShow;
};

export type TraktWatchlistMovie = {
  rank?: number;
  listed_at: string;
  type?: "movie";
  movie: TraktMovie;
};

export type TraktWatchlistShow = {
  rank?: number;
  listed_at: string;
  type?: "show";
  show: TraktShow;
};

export type TraktRatedMovie = {
  rated_at: string;
  rating: number;
  type?: "movie";
  movie: TraktMovie;
};

export type TraktRatedShow = {
  rated_at: string;
  rating: number;
  type?: "show";
  show: TraktShow;
};

export type TraktUserList = {
  name: string;
  ids: {
    trakt?: number | null;
    slug?: string | null;
  };
  item_count?: number | null;
  updated_at?: string | null;
};

export type TraktListMovie = {
  rank?: number;
  listed_at?: string;
  type?: "movie";
  movie: TraktMovie;
};

export type TraktListShow = {
  rank?: number;
  listed_at?: string;
  type?: "show";
  show: TraktShow;
};

export type TraktSyncMovie = TraktMovie & {
  watched_at?: string;
  listed_at?: string;
  rated_at?: string;
  rating?: number;
};

export type TraktSyncShow = TraktShow & {
  listed_at?: string;
  rated_at?: string;
  rating?: number;
};

export type TraktSyncEpisode = TraktEpisode & {
  watched_at?: string;
};

export type TraktSyncRequest = {
  episodes?: TraktSyncEpisode[];
  movies?: TraktSyncMovie[];
  shows?: TraktSyncShow[];
};

export type TraktSyncResponse = {
  added?: Record<string, number>;
  deleted?: Record<string, number>;
  existing?: Record<string, number>;
  not_found?: {
    episodes?: TraktSyncEpisode[];
    movies?: TraktSyncMovie[];
    shows?: TraktSyncShow[];
  };
};

export type TraktAuth = {
  accessToken: string;
  clientId: string;
};

export type TraktOAuthTokenResponse = {
  access_token: string;
  created_at?: number;
  expires_in: number;
  refresh_token: string;
  scope?: string;
  token_type: string;
};

export type TraktRequestOptions = {
  body?: unknown;
  clientId: string;
  method?: "GET" | "POST" | "DELETE" | "PUT";
  query?: Record<string, string | number | boolean | null | undefined>;
  accessToken?: string;
};

export type TraktPagination = {
  itemCount: number | null;
  limit: number | null;
  page: number | null;
  pageCount: number | null;
};

export type TraktPaginatedResponse<T> = {
  items: T;
  pagination: TraktPagination;
};

function traktUrl(
  path: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
) {
  const url = new URL(`${traktBaseUrl}${path}`);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  return url;
}

function withTraktHeaders(clientId: string, accessToken?: string) {
  const headers = new Headers({
    accept: "application/json",
    "content-type": "application/json",
    "trakt-api-key": clientId,
    "trakt-api-version": traktApiVersion,
    "user-agent": traktUserAgent,
  });

  if (accessToken) {
    headers.set("authorization", `Bearer ${accessToken}`);
  }

  return headers;
}

export async function fetchTraktJson<T>(
  path: string,
  options: TraktRequestOptions,
): Promise<T> {
  const response = await fetch(traktUrl(path, options.query), {
    method: options.method ?? "GET",
    headers: withTraktHeaders(options.clientId, options.accessToken),
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  return parseJsonResponse<T>(response);
}

export async function fetchTraktJsonPage<T>(
  path: string,
  options: TraktRequestOptions,
): Promise<TraktPaginatedResponse<T>> {
  const response = await fetch(traktUrl(path, options.query), {
    method: options.method ?? "GET",
    headers: withTraktHeaders(options.clientId, options.accessToken),
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const items = await parseJsonResponse<T>(response);

  return {
    items,
    pagination: parseTraktPagination(response.headers),
  };
}

function parseTraktPagination(headers: Headers): TraktPagination {
  return {
    itemCount: readPositiveHeader(headers, "x-pagination-item-count"),
    limit: readPositiveHeader(headers, "x-pagination-limit"),
    page: readPositiveHeader(headers, "x-pagination-page"),
    pageCount: readPositiveHeader(headers, "x-pagination-page-count"),
  };
}

function readPositiveHeader(headers: Headers, name: string) {
  const rawValue = headers.get(name);

  if (!rawValue) {
    return null;
  }

  const value = Number(rawValue);

  return Number.isInteger(value) && value > 0 ? value : null;
}

export function getTraktAuthorizeUrl({
  clientId,
  redirectUri,
  state,
}: {
  clientId: string;
  redirectUri: string;
  state: string;
}) {
  const url = new URL("/oauth/authorize", traktWebBaseUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  return url;
}

export async function exchangeTraktCode({
  clientId,
  clientSecret,
  code,
  redirectUri,
}: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}) {
  const response = await fetch(`${traktBaseUrl}/oauth/token`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "trakt-api-key": clientId,
      "trakt-api-version": traktApiVersion,
      "user-agent": traktUserAgent,
    },
    body: JSON.stringify({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  return parseJsonResponse<TraktOAuthTokenResponse>(response);
}

export async function refreshTraktToken({
  clientId,
  clientSecret,
  refreshToken,
  redirectUri,
}: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  redirectUri: string;
}) {
  const response = await fetch(`${traktBaseUrl}/oauth/token`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "trakt-api-key": clientId,
      "trakt-api-version": traktApiVersion,
      "user-agent": traktUserAgent,
    },
    body: JSON.stringify({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "refresh_token",
    }),
  });

  return parseJsonResponse<TraktOAuthTokenResponse>(response);
}

export function isTraktInvalidGrantError(error: unknown) {
  if (!isAppError(error)) {
    return false;
  }

  if (error.message === "invalid_grant") {
    return true;
  }

  const cause = error.cause;

  return Boolean(
    cause &&
      typeof cause === "object" &&
      "error" in cause &&
      cause.error === "invalid_grant",
  );
}

export function getTraktUserSettings(auth: TraktAuth) {
  return fetchTraktJson<{ user?: { username?: string; ids?: { slug?: string } } }>(
    "/users/settings",
    { accessToken: auth.accessToken, clientId: auth.clientId },
  );
}

export function listTraktHistoryMovies(
  auth: TraktAuth,
  options: { page: number; limit: number; startAt?: string | null },
) {
  return fetchTraktJson<TraktHistoryMovie[]>("/users/me/history/movies", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
      start_at: options.startAt,
    },
  });
}

export function listTraktHistoryMoviesPage(
  auth: TraktAuth,
  options: { page: number; limit: number; startAt?: string | null },
) {
  return fetchTraktJsonPage<TraktHistoryMovie[]>("/users/me/history/movies", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
      start_at: options.startAt,
    },
  });
}

export function listTraktHistoryShowsPage(
  auth: TraktAuth,
  options: { page: number; limit: number; startAt?: string | null },
) {
  return fetchTraktJsonPage<TraktHistoryEpisode[]>("/users/me/history/shows", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
      start_at: options.startAt,
    },
  });
}

export function listTraktWatchlistMovies(
  auth: TraktAuth,
  options: { page: number; limit: number },
) {
  return fetchTraktJson<TraktWatchlistMovie[]>("/users/me/watchlist/movies/added", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
    },
  });
}

export function listTraktWatchlistMoviesPage(
  auth: TraktAuth,
  options: { page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktWatchlistMovie[]>("/users/me/watchlist/movies/added", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
    },
  });
}

export function listTraktWatchlistShowsPage(
  auth: TraktAuth,
  options: { page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktWatchlistShow[]>("/users/me/watchlist/shows/added", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
    },
  });
}

export function listTraktRatedMovies(
  auth: TraktAuth,
  options?: { page?: number; limit?: number },
) {
  return fetchTraktJson<TraktRatedMovie[]>("/users/me/ratings/movies", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options?.page,
      limit: options?.limit,
    },
  });
}

export function listTraktRatedMoviesPage(
  auth: TraktAuth,
  options: { page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktRatedMovie[]>("/users/me/ratings/movies", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
    },
  });
}

export function listTraktRatedShowsPage(
  auth: TraktAuth,
  options: { page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktRatedShow[]>("/users/me/ratings/shows", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
    },
  });
}

export function listTraktUserListsPage(
  auth: TraktAuth,
  options: { page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktUserList[]>("/users/me/lists", {
    accessToken: auth.accessToken,
    clientId: auth.clientId,
    query: {
      page: options.page,
      limit: options.limit,
    },
  });
}

export function listTraktListMovieItemsPage(
  auth: TraktAuth,
  options: { listId: number | string; page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktListMovie[]>(
    `/users/me/lists/${encodeURIComponent(String(options.listId))}/items/movies`,
    {
      accessToken: auth.accessToken,
      clientId: auth.clientId,
      query: {
        page: options.page,
        limit: options.limit,
      },
    },
  );
}

export function listTraktListShowItemsPage(
  auth: TraktAuth,
  options: { listId: number | string; page: number; limit: number },
) {
  return fetchTraktJsonPage<TraktListShow[]>(
    `/users/me/lists/${encodeURIComponent(String(options.listId))}/items/shows`,
    {
      accessToken: auth.accessToken,
      clientId: auth.clientId,
      query: {
        page: options.page,
        limit: options.limit,
      },
    },
  );
}

export function addTraktHistory(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktSyncResponse>("/sync/history", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function removeTraktHistory(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktSyncResponse>("/sync/history/remove", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function addTraktWatchlist(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktSyncResponse>("/sync/watchlist", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function removeTraktWatchlist(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktSyncResponse>("/sync/watchlist/remove", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

type TraktHiddenResponse = {
  not_found?: { shows?: Array<{ ids?: { tmdb?: number | null } }> };
};

export function addTraktDroppedShows(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktHiddenResponse>("/users/hidden/dropped", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function removeTraktDroppedShows(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktHiddenResponse>("/users/hidden/dropped/remove", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function setTraktRatings(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktSyncResponse>("/sync/ratings", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function removeTraktRatings(auth: TraktAuth, body: TraktSyncRequest) {
  return fetchTraktJson<TraktSyncResponse>("/sync/ratings/remove", {
    accessToken: auth.accessToken,
    body,
    clientId: auth.clientId,
    method: "POST",
  });
}

export function createTraktList(auth: TraktAuth, name: string) {
  return fetchTraktJson<TraktUserList>("/users/me/lists", {
    accessToken: auth.accessToken,
    body: { name, privacy: "private" },
    clientId: auth.clientId,
    method: "POST",
  });
}

export function addTraktListItems(
  auth: TraktAuth,
  listId: number | string,
  body: TraktSyncRequest,
) {
  return fetchTraktJson<TraktSyncResponse>(
    `/users/me/lists/${encodeURIComponent(String(listId))}/items`,
    { accessToken: auth.accessToken, body, clientId: auth.clientId, method: "POST" },
  );
}

export function removeTraktListItems(
  auth: TraktAuth,
  listId: number | string,
  body: TraktSyncRequest,
) {
  return fetchTraktJson<TraktSyncResponse>(
    `/users/me/lists/${encodeURIComponent(String(listId))}/items/remove`,
    { accessToken: auth.accessToken, body, clientId: auth.clientId, method: "POST" },
  );
}
