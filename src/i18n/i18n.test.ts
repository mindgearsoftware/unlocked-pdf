import { describe, expect, it } from "vitest";
import { SITE, TAGLINE } from "../config";
import { ALL_DICTS } from "../hub/texts";
import { DICTIONARIES, format, pickLang, t, tError } from "./index";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const appOnly = (k: string) => k.startsWith("app.") || k.startsWith("library.");

describe("i18n", () => {
  it("English and Romanian have every string, the other languages every website string", () => {
    const en = DICTIONARIES.en as Record<string, string>;
    for (const [lang, dict] of Object.entries(ALL_DICTS) as [string, Record<string, string>][]) {
      const want = Object.keys(en).filter((k) => lang === "en" || lang === "ro" || !appOnly(k)).sort();
      expect(Object.keys(dict).sort(), lang).toEqual(want);
      for (const k of want) {
        expect(dict[k].trim(), `${lang}:${k}`).not.toBe("");
        expect(placeholders(dict[k]), `${lang}:${k}`).toEqual(placeholders(en[k]));
      }
    }
  });

  it("picks the first supported browser language, English otherwise", () => {
    expect(pickLang(["ro-RO", "en-US"])).toBe("ro");
    expect(pickLang(["de-DE", "ro"])).toBe("ro");
    expect(pickLang(["en-GB", "ro"])).toBe("en");
    expect(pickLang(["fr-FR"])).toBe("en");
    expect(pickLang([])).toBe("en");
  });

  it("fills the brand and the caller's values", () => {
    expect(t("donate.title", {}, "en")).toBe(`${SITE.name} is free`);
    expect(t("thumbs.page", { n: 3 }, "ro")).toBe("Pagina 3");
    expect(format("{tagline}", {}, "ro")).toBe(TAGLINE.ro);
    expect(tError("error.notPdf")).not.toBe("error.notPdf");
    expect(tError("something else")).toBe("something else");
  });
});
