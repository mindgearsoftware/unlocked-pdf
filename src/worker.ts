/// <reference lib="webworker" />
/**
 * Worker-ul cu motorul PDF: ține documentul și versiunile lui (pentru Anulează/Refă), ca pagina să nu înghețe.
 * Fiecare schimbare a documentului (ștergere, pagini) face o versiune nouă; Anulează cere o versiune veche înapoi.
 */
import type { Engine as EngineT, Fonts } from "./engine/engine";
import type { Box, Component, EraseWhat, Overlay } from "./engine/types";

export type Request =
  | { type: "open"; bytes: Uint8Array }
  | { type: "render"; page: number; scale: number }
  | { type: "components"; page: number }
  | { type: "erase"; page: number; rects: Box[]; what: EraseWhat }
  | { type: "eraseComponent"; page: number; component: Component }
  | { type: "commit" }
  | { type: "restore"; version: number }
  | { type: "deletePage"; page: number }
  | { type: "rotatePage"; page: number; delta: 90 | -90 }
  | { type: "movePage"; from: number; to: number }
  | { type: "insertBlank"; at: number; width: number; height: number }
  | { type: "merge"; bytes: Uint8Array }
  | { type: "images"; images: Uint8Array[]; append: boolean }
  | { type: "extract"; pages: number[]; overlays: Overlay[] }
  | { type: "export"; overlays: Overlay[] }
  | { type: "pdfRect"; page: number; box: Box }
  | { type: "search"; query: string }
  | { type: "fields"; page: number }
  | { type: "setField"; page: number; widget: number; value: string | boolean }
  | { type: "font"; key: string };

/** Câte versiuni ale documentului se țin pentru Anulează (fiecare e o copie întreagă a PDF-ului). */
const MAX_VERSIONS = 40;

/**
 * The engine (with PDF.js) is a large module. Imported statically, the worker's message handler would only be set once
 * it is loaded, and a message sent meanwhile (an "Open with" at app start) would be lost. So the handler is set at
 * once and the engine is imported here; requests wait for it, in order.
 */
const BASE = import.meta.env.BASE_URL;
const fetchBytes = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new Uint8Array(await r.arrayBuffer());
};
const ready = Promise.all([import("./engine/engine"), import("./engine/pdfjs")]).then(([e, p]) => {
  // PDF.js's data files are served by us, next to the page (see vite.config.ts)
  p.configurePdfjs((kind, file) => fetchBytes(
    kind === "cmap" ? `${BASE}pdfjs/cmaps/${file}`
      : kind === "wasm" ? `${BASE}pdfjs/wasm/${file}`
      : file.startsWith("Liberation") ? `${BASE}fonts/liberation/${file}` : `${BASE}pdfjs/standard_fonts/${file}`,
  ));
  return e;
});
let Engine: typeof EngineT;
let engine: EngineT | null = null;
let fonts: Fonts | null = null;
const versions = new Map<number, Uint8Array>();
let version = 0;

async function loadFonts(): Promise<Fonts> {
  if (fonts) return fonts;
  const get = (f: string) => fetchBytes(`${BASE}fonts/${f}`);
  const [regular, bold] = await Promise.all([get("NotoSans-Regular.ttf"), get("NotoSans-Bold.ttf")]);
  fonts = { regular, bold, liberation: (file) => get(`liberation/${file}`) };
  return fonts;
}

function need(): EngineT {
  if (!engine) throw new Error("error.noDocument");
  return engine;
}

/** Ține versiunea de acum a documentului; întoarce numărul ei. */
async function snapshot(): Promise<number> {
  version += 1;
  versions.set(version, await need().save());
  for (const v of [...versions.keys()].sort((a, b) => a - b)) {
    if (versions.size <= MAX_VERSIONS) break;
    versions.delete(v);
  }
  return version;
}

async function openDoc(bytes: Uint8Array) {
  const next = await Engine.open(bytes, await loadFonts());
  await engine?.close();
  engine = next;
  versions.clear();
  version = 0;
  versions.set(0, await engine.save());
  return { pages: engine.pages(), version, form: engine.hasForm() };
}

async function handle(r: Request): Promise<{ result: unknown; transfer?: Transferable[] }> {
  switch (r.type) {
    case "open":
      return { result: await openDoc(r.bytes) };
    case "images": {
      const bytes = await Engine.fromImages(r.images);
      if (!r.append) return { result: await openDoc(bytes) };
      await need().merge(bytes);
      return { result: { pages: need().pages(), version: await snapshot() } };
    }
    case "extract": {
      // like export: baked on a copy, so the open document is untouched
      const copy = await Engine.open(await need().save(), await loadFonts());
      await copy.bake(r.overlays.filter((o) => r.pages.includes(o.page)));
      const bytes = await copy.extract(r.pages);
      await copy.close();
      return { result: bytes, transfer: [bytes.buffer] };
    }
    case "render": {
      const out = await need().render(r.page, r.scale);
      return { result: out, transfer: [out.pixels.buffer] };
    }
    case "components":
      return { result: need().components(r.page) };
    case "erase":
      need().erase(r.page, r.rects, r.what);
      return { result: null };
    case "eraseComponent":
      need().eraseComponent(r.page, r.component);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "commit":
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "restore": {
      const bytes = versions.get(r.version);
      if (!bytes) throw new Error("error.noVersion");
      await need().replace(bytes);
      version = r.version;
      return { result: { pages: need().pages(), version } };
    }
    case "deletePage":
      need().deletePage(r.page);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "rotatePage":
      need().rotatePage(r.page, r.delta);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "movePage":
      need().movePage(r.from, r.to);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "insertBlank":
      need().insertBlank(r.at, r.width, r.height);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "merge":
      await need().merge(r.bytes);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "search":
      return { result: need().search(r.query) };
    case "fields":
      return { result: need().fields(r.page) };
    case "setField":
      await need().setField(r.page, r.widget, r.value);
      return { result: { pages: need().pages(), version: await snapshot() } };
    case "font": {
      const f = need().webFont(r.key);
      return { result: f, transfer: f.data ? [f.data.buffer] : [] };
    }
    case "pdfRect":
      return { result: need().pdfRect(r.page, r.box) };
    case "export": {
      // pe o copie: obiectele se scriu în pagini doar în fișierul descărcat, editarea continuă neatinsă
      const copy = await Engine.open(await need().save(), await loadFonts());
      await copy.bake(r.overlays);
      const bytes = await copy.save();
      await copy.close();
      return { result: bytes, transfer: [bytes.buffer] };
    }
  }
}

self.onmessage = async (ev: MessageEvent<{ id: number; req: Request }>) => {
  const { id, req } = ev.data;
  try {
    Engine ??= (await ready).Engine;
    const { result, transfer } = await handle(req);
    (self as DedicatedWorkerGlobalScope).postMessage({ id, ok: true, result }, transfer ?? []);
  } catch (e) {
    (self as DedicatedWorkerGlobalScope).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
