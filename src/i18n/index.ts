/**
 * A deliberately tiny i18n layer: one flat dictionary per language, `t(key, vars)`, and a change signal.
 * On the website the language is the page's (each language has its own address, /unlocked/<lang>/pdf/), and the
 * other dictionaries are loaded only when someone switches to them. The Android app has English and Romanian and
 * takes a saved choice, else the phone's preferred languages, else English.
 */
import { HUB_LANGS, IS_APP, SITE, TAGLINE, type HubLang } from "../config";
import en from "./en";
import ro from "./ro";

export type Key = keyof typeof en;
export type Dict = Record<Key, string>;
/** The Android app's own texts, kept in English and Romanian only (the website never shows them). */
type AppKey = Extract<Key, `app.${string}` | `library.${string}`>;
export type WebDict = Omit<Dict, AppKey>;
export type Lang = HubLang;

export const LANGS: { id: Lang; label: string; name: string }[] = IS_APP
  ? [{ id: "en", label: "EN", name: "English" }, { id: "ro", label: "RO", name: "Română" }]
  : HUB_LANGS.map((l) => ({ id: l.id, label: l.label, name: l.name }));

const DICTS: Partial<Record<Lang, Partial<Dict>>> = { en, ro };
const LOADERS: Record<Exclude<Lang, "en" | "ro">, () => Promise<{ default: WebDict }>> = {
  bg: () => import("./bg"), cs: () => import("./cs"), sk: () => import("./sk"), pl: () => import("./pl"),
  hu: () => import("./hu"), hr: () => import("./hr"), sl: () => import("./sl"), sr: () => import("./sr"),
  uk: () => import("./uk"),
};
const SAVED = "lang";
const isLang = (s: string | null | undefined): s is Lang => LANGS.some((l) => l.id === s);

/** A language's dictionary, loaded once. */
export async function loadLang(l: Lang): Promise<void> {
  if (DICTS[l]) return;
  DICTS[l] = (await LOADERS[l as keyof typeof LOADERS]()).default;
}

/** First supported language in the browser's preference list (so "de, ro" picks Romanian, "en, ro" English). */
export function pickLang(prefs: readonly string[]): Lang {
  for (const p of prefs) {
    const base = p.toLowerCase().split("-")[0];
    if (base === "ro" || base === "mo") return "ro";
    if (base === "en") return "en";
  }
  return "en";
}

/** The language saved by an earlier switch, if any. */
export function savedLang(): Lang | null {
  try {
    const s = localStorage.getItem(SAVED);
    return isLang(s) ? s : null;
  } catch { return null; /* storage blocked */ }
}

function detect(): Lang {
  if (!IS_APP && typeof document !== "undefined" && isLang(document.documentElement.lang)) return document.documentElement.lang as Lang;
  const saved = savedLang();
  if (saved) return saved;
  if (typeof navigator === "undefined") return "en";
  return pickLang(navigator.languages?.length ? navigator.languages : [navigator.language ?? "en"]);
}

let lang: Lang = detect();
const listeners = new Set<() => void>();

/** Resolves when the starting language's dictionary is there (the page renders after it). */
export const ready: Promise<void> = loadLang(lang).catch(() => { lang = "en"; });

export const getLang = () => lang;

export async function setLang(next: Lang) {
  if (next === lang) return;
  await loadLang(next);
  lang = next;
  try { localStorage.setItem(SAVED, next); } catch { /* the choice just won't persist */ }
  if (typeof document !== "undefined") document.documentElement.lang = next;
  // on the website each language has its own address: switch to it in place, so an open document stays open
  if (!IS_APP && typeof location !== "undefined" && location.pathname.endsWith("/pdf/")) {
    const path = import.meta.env.BASE_URL + (HUB_LANGS.find((l) => l.id === next)?.path ?? "") + "pdf/";
    history.replaceState(history.state, "", path + location.search + location.hash);
  }
  listeners.forEach((l) => l());
}

export function onLang(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function format(s: string, vars: Record<string, string | number>, l: Lang): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) =>
    k in vars ? String(vars[k]) : k === "brand" ? SITE.name : k === "tagline" ? TAGLINE[l] : m);
}

export function t(key: Key, vars: Record<string, string | number> = {}, l: Lang = lang): string {
  return format(DICTS[l]?.[key] ?? en[key], vars, l);
}

/** Errors from the engine/worker carry a dictionary key as their message; anything else is shown as is. */
export function tError(message: string): string {
  return message in en ? t(message as Key) : message;
}

/** Locale for dates and numbers: English pages use British formats. */
export const locale = (l: Lang = lang) => (l === "en" ? "en-GB" : l);

export const DICTIONARIES = DICTS;
