/**
 * Recent documents (Android app only): a copy of each opened PDF, and later of each saved version, kept in the
 * app's own IndexedDB on the phone, so it can be reopened from the start screen. Nothing leaves the device. The list
 * is bounded by count and total size; the oldest entries go first.
 */
export type Entry = { id: string; name: string; size: number; pages: number; thumb: string; at: number };
type Stored = Entry & { bytes: Uint8Array };

export const LIMITS = { count: 24, bytes: 250 * 1024 * 1024, single: 60 * 1024 * 1024 };

/** Which entries to drop so the list fits the limits (newest kept first). Pure. */
export function prune(entries: Entry[], limits = LIMITS): string[] {
  const sorted = [...entries].sort((a, b) => b.at - a.at);
  const drop: string[] = [];
  let total = 0, kept = 0;
  for (const e of sorted) {
    if (kept < limits.count && total + e.size <= limits.bytes && e.size <= limits.single) { kept++; total += e.size; }
    else drop.push(e.id);
  }
  return drop;
}

const DB = "library", STORE = "docs";

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then((d) => new Promise<T | undefined>((ok, fail) => {
    const t = d.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => { ok(req ? req.result : undefined); d.close(); };
    t.onerror = () => { fail(t.error); d.close(); };
  }));
}

const listeners = new Set<() => void>();
export const onLibrary = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const changed = () => listeners.forEach((l) => l());

/** The entries without their bytes, newest first. */
export async function list(): Promise<Entry[]> {
  const all = (await tx<Stored[]>("readonly", (s) => s.getAll() as IDBRequest<Stored[]>)) ?? [];
  return all.map(({ bytes: _b, ...e }) => e).sort((a, b) => b.at - a.at);
}

export async function put(e: Entry, bytes: Uint8Array) {
  if (bytes.length > LIMITS.single) return;
  await tx("readwrite", (s) => { s.put({ ...e, size: bytes.length, bytes }); });
  const drop = prune(await list());
  if (drop.length) await tx("readwrite", (s) => { for (const id of drop) s.delete(id); });
  changed();
}

export async function load(id: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  const e = await tx<Stored>("readonly", (s) => s.get(id) as IDBRequest<Stored>);
  return e ? { name: e.name, bytes: e.bytes } : null;
}

/** Marks an entry as just used (it moves to the top). */
export async function touch(id: string) {
  const e = await tx<Stored>("readonly", (s) => s.get(id) as IDBRequest<Stored>);
  if (!e) return;
  await tx("readwrite", (s) => { s.put({ ...e, at: Date.now() }); });
  changed();
}

export async function remove(id: string) {
  await tx("readwrite", (s) => { s.delete(id); });
  changed();
}
