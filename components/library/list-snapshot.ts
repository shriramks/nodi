// Keeps a list's loaded titles and scroll position while a title is open, so Back returns to the
// same place. Held in memory only: a reload starts at the top.

type Entry = { value: unknown; scrollY: number; popsAtSave: number };

const entries = new Map<string, Entry>();
let pops = 0;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => { pops += 1; }, true);
}

export function saveListSnapshot(key: string, value: unknown) {
  entries.set(key, { value, scrollY: window.scrollY, popsAtSave: pops });
}

/** Returns the snapshot only if the list is being reached by going back or forward. */
export function readListSnapshot<T>(key: string): { value: T; scrollY: number } | null {
  const entry = entries.get(key);
  if (!entry || pops === entry.popsAtSave) return null;
  return { value: entry.value as T, scrollY: entry.scrollY };
}

export function dropListSnapshot(key: string) {
  entries.delete(key);
}

export function clearListSnapshots() {
  entries.clear();
}
