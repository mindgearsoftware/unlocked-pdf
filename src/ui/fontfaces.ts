/**
 * The fonts of edited lines in the browser: the PDF's own font program, loaded as a FontFace under the family the
 * engine named, with the closest Liberation font behind it (for letters the program lacks, for standard fonts that
 * are not embedded, and while it loads). Text without an original font stays in Noto Sans ("Foaie Sans").
 */
import type { FontStyle, OrigFont, TextObject } from "../engine/types";
import { pdf } from "../pdf";

const LIB: Record<FontStyle["kind"], string> = { sans: "Foaie Lib Sans", serif: "Foaie Lib Serif", mono: "Foaie Lib Mono" };

export const libFamily = (s: FontStyle) => LIB[s.kind];

const faces = new Map<string, Promise<boolean>>();
const programs = new Map<string, Promise<boolean>>();

/** Registers a font program once per family; false if the browser refuses it (the Liberation font then shows). */
export function ensureFace(family: string, data: Uint8Array, s: FontStyle): Promise<boolean> {
  let p = programs.get(family);
  if (!p) {
    p = (async () => {
      try {
        const face = new FontFace(family, data, { weight: s.bold ? "700" : "400", style: s.italic ? "italic" : "normal" });
        await face.load();
        document.fonts.add(face);
        return true;
      } catch {
        return false;
      }
    })();
    programs.set(family, p);
    faces.set(family, p);
  }
  return p;
}

/** The family to write an edited line with: its own program if the browser takes it, else the closest Liberation. */
export async function familyFor(f: Omit<OrigFont, "family">): Promise<string> {
  const web = await pdf.font(f.key).catch(() => null);
  if (web?.data && (await ensureFace(web.family, web.data, f))) return web.family;
  return libFamily(f);
}

/** After a reload of the overlays (undo, a saved session), a family not registered in this page is loaded again. */
export function loadFaceOf(o: TextObject) {
  const f = o.font;
  if (!f || f.family === libFamily(f) || faces.has(f.family)) return;
  faces.set(f.family, pdf.font(f.key).then((w) => (w.data && w.family === f.family ? ensureFace(f.family, w.data, f) : false), () => false));
}

/** CSS for a text object: family stack, weight, slant and spacing, in page units (multiply by the zoom). */
export function textStyle(o: Pick<TextObject, "bold" | "font">) {
  const f = o.font;
  if (!f) return { fontFamily: `"Foaie Sans"`, fontWeight: o.bold ? 700 : 400, fontStyle: "normal" as const, letter: 0, word: 0, scale: 1 };
  return {
    fontFamily: `"${f.family}", "${libFamily(f)}"`,
    fontWeight: f.bold ? 700 : 400,
    fontStyle: (f.italic ? "italic" : "normal") as "italic" | "normal",
    letter: f.spacing || 0,
    word: f.words || 0,
    scale: f.scale || 1,
  };
}
