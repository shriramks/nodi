"use server";

import { headers } from "next/headers";

import { getErrorMessage, isAppError } from "@/lib/errors";
import {
  syncContextLists,
  type ContextListMode,
  type ContextListResult,
} from "@/lib/providers/trakt/context-lists";

export type ContextListResponse =
  | { ok: true; lists: ContextListResult[] }
  | { ok: false; message: string };

export async function syncContextListsAction(mode: ContextListMode): Promise<ContextListResponse> {
  const headerStore = await headers();
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "localhost:3000";

  try {
    return { ok: true, lists: await syncContextLists(mode, `${proto}://${host}`) };
  } catch (error) {
    console.error("[syncContextListsAction] failed", { mode, error });
    return {
      ok: false,
      // 420 is Trakt's "account limit exceeded".
      message:
        isAppError(error) && error.status === 420
          ? "Trakt refused: your account's list limit is reached."
          : getErrorMessage(error),
    };
  }
}
