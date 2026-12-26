import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache, Suspense } from "react";

import {
  MovieDetailView,
  MovieRelatedMovies,
  MovieRelatedMoviesLoading,
} from "@/components/movie/movie-detail-view";
import { requireUser } from "@/lib/auth/server";
import { throwDatabaseError } from "@/lib/db/errors";
import { isAppError, AppError } from "@/lib/errors";
import {
  toMovieCastPayloads,
  toTmdbMovieIngestPayload,
} from "@/lib/providers/tmdb/adapters";
import {
  getTmdbMovieDetailsWithAppendedResponses,
  loadTmdbAuthForCurrentUser,
  timeTmdbRemoteDetailLoad,
  type TmdbMovieCredits,
  type TmdbMovieDetailsWithAppendedResponses,
  type TmdbMovieAppendToResponse,
} from "@/lib/providers/tmdb/client";
import { getRelatedTmdbMovies } from "@/lib/providers/tmdb/related";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TmdbUserStateActions } from "./tmdb-movie-detail-client";
import {
  addTmdbToWatchlistAction,
  markTmdbWatchedAction,
} from "../../actions";

type TmdbMovieDetailPageProps = {
  params: Promise<{ tmdbId: string }>;
};

const movieDetailAppendToResponse: TmdbMovieAppendToResponse[] = [
  "credits",
  "keywords",
  "recommendations",
  "similar",
];

export async function generateMetadata({
  params,
}: TmdbMovieDetailPageProps): Promise<Metadata> {
  try {
    const { tmdbId: rawTmdbId } = await params;
    const tmdbId = normalizeTmdbId(rawTmdbId);
    const detail = await loadTmdbMovieDetail(tmdbId);
    return { title: detail.title };
  } catch {
    return { title: "Movie" };
  }
}

export default async function TmdbMovieDetailPage({
  params,
}: TmdbMovieDetailPageProps) {
  const { tmdbId: rawTmdbId } = await params;
  const tmdbId = normalizeTmdbId(rawTmdbId);
  await redirectIfSaved(tmdbId);
  const auth = await loadTmdbAuthForCurrentUser();
  const detail = await loadTmdbMovieOrNotFound(tmdbId);
  const credits = appendedCredits(detail);
  const relatedMovies = getRelatedTmdbMovies(detail.id, { auth, credits, detail });
  const ingestPayload = toTmdbMovieIngestPayload(detail, credits);

  return (
    <MovieDetailView
      actions={
        <TmdbUserStateActions
          addToWatchlist={addTmdbToWatchlistAction.bind(null, ingestPayload)}
          markWatched={markTmdbWatchedAction.bind(null, ingestPayload)}
          title={toDetailMovie(detail, credits).title}
        />
      }
      movie={toDetailMovie(detail, credits)}
      relatedMovies={
        <Suspense fallback={<MovieRelatedMoviesLoading />}>
          <MovieRelatedMovies movies={relatedMovies} />
        </Suspense>
      }
      status={null}
    />
  );
}

async function redirectIfSaved(tmdbId: number) {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();

  const { data: mapping, error: mappingError } = await supabase
    .from("media_provider_mappings")
    .select("media_id")
    .eq("provider", "tmdb")
    .eq("provider_media_type", "movie")
    .eq("provider_id", String(tmdbId))
    .maybeSingle();

  if (mappingError) {
    throwDatabaseError("Failed to check TMDB movie mapping.", mappingError);
  }

  if (!mapping?.media_id) return;

  const { data: userMedia, error: userMediaError } = await supabase
    .from("user_media")
    .select("media_id")
    .eq("user_id", user.id)
    .eq("media_id", mapping.media_id)
    .maybeSingle();

  if (userMediaError) {
    throwDatabaseError("Failed to check user media state.", userMediaError);
  }

  if (userMedia) {
    redirect(`/movie/${mapping.media_id}`);
  }
}

const loadTmdbMovieDetail = cache((tmdbId: number) =>
  timeTmdbRemoteDetailLoad(
    { id: tmdbId, resource: "movie", route: "/movie/tmdb/[tmdbId]" },
    () => getTmdbMovieDetailsWithAppendedResponses(tmdbId, movieDetailAppendToResponse),
  ),
);

async function loadTmdbMovieOrNotFound(tmdbId: number) {
  try {
    return await loadTmdbMovieDetail(tmdbId);
  } catch (error) {
    if (isAppError(error) && error.status === 404) {
      notFound();
    }

    throw error;
  }
}

function appendedCredits(detail: TmdbMovieDetailsWithAppendedResponses): TmdbMovieCredits {
  return detail.credits ?? { id: detail.id, cast: [], crew: [] };
}

function normalizeTmdbId(value: string) {
  const tmdbId = Number(value);

  if (!Number.isInteger(tmdbId) || tmdbId < 1) {
    throw new AppError("Invalid TMDB movie id.", {
      code: "VALIDATION_ERROR",
      status: 400,
    });
  }

  return tmdbId;
}

function toDetailMovie(detail: TmdbMovieDetailsWithAppendedResponses, credits: TmdbMovieCredits) {
  const primaryGenre = detail.genres?.[0] ?? null;
  const releaseDate = normalizeDate(detail.release_date);

  return {
    title: normalizeText(detail.title) ?? "Untitled movie",
    tmdb_id: detail.id,
    poster_path: detail.poster_path ?? null,
    release_date: releaseDate,
    release_year: releaseYear(releaseDate),
    original_language: normalizeText(detail.original_language),
    primary_genre_name: normalizeText(primaryGenre?.name),
    overview: normalizeText(detail.overview),
    backdrop_path: detail.backdrop_path ?? null,
    runtime_minutes: detail.runtime && detail.runtime > 0 ? detail.runtime : null,
    tmdb_vote_average: oneDecimal(detail.vote_average),
    tmdb_vote_count: detail.vote_count ?? null,
    cast: toMovieCastPayloads(credits).map((member) => ({
      id: `${member.tmdb_person_id}-${member.cast_order ?? "x"}-${member.character_name ?? ""}`,
      tmdb_person_id: member.tmdb_person_id,
      name: member.name,
      character_name: member.character_name,
      profile_path: member.profile_path,
    })),
  };
}

function normalizeDate(value: string | null | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function normalizeText(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function oneDecimal(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }

  return Math.round(value * 10) / 10;
}

function releaseYear(releaseDate: string | null) {
  if (!releaseDate) {
    return null;
  }

  const year = Number(releaseDate.slice(0, 4));
  return Number.isInteger(year) ? year : null;
}
