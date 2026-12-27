/**
 * The hub's texts for every language, read straight from the dictionaries. Only the build (which writes each
 * language's page) and the development page use this, so every dictionary can be imported here at once.
 */
import type { HubLang } from "../config";
import { format, type Key, type WebDict } from "../i18n";
import en from "../i18n/en";
import ro from "../i18n/ro";
import bg from "../i18n/bg";
import cs from "../i18n/cs";
import sk from "../i18n/sk";
import pl from "../i18n/pl";
import hu from "../i18n/hu";
import hr from "../i18n/hr";
import sl from "../i18n/sl";
import sr from "../i18n/sr";
import uk from "../i18n/uk";

export type HubKey = Extract<Key, `hub.${string}`> | "foot.support";
export type WebKey = keyof WebDict;
export const ALL_DICTS: Record<HubLang, WebDict> = { en, ro, bg, cs, sk, pl, hu, hr, sl, sr, uk };

/** A text in the given language, with {brand} and {tagline} filled in. */
export function ht(lang: HubLang, key: WebKey): string {
  return format(ALL_DICTS[lang][key], {}, lang);
}
