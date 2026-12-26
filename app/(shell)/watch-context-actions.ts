"use server";

import { revalidatePath } from "next/cache";

import { updateWatchContext } from "@/lib/db/mutations/watch-context";
import type { WatchContext } from "@/lib/media/watch-context";

export async function saveWatchContextAction(ids: string[], context: WatchContext): Promise<void> {
  await updateWatchContext(ids, context);
  revalidatePath("/", "layout");
}
