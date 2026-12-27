/**
 * Motorul editorului PDF: documentul ținut cu pdf-lib (citire, scriere, pagini, formulare), desenat și citit cu
 * PDF.js, plus codul nostru pentru ce nu fac ele: redactarea reală, liniile de text cu fontul lor, editarea în
 * fontul original. Rulează în worker-ul din browser și în testele din Node; nu știe nimic despre interfață.
 *
 * „Șters” înseamnă șters din fișier: textul, imaginile, desenele ies din conținutul paginii (redact.ts), nu sunt
 * acoperite cu alb; ce se șterge nu se mai poate copia, căuta sau recupera din PDF.
 */
import fontkit from "@pdf-lib/fontkit";
import {
  degrees, PDFArray, PDFContext, PDFDict, PDFDocument, PDFFont, PDFHexString, PDFName, PDFNumber, PDFObject, PDFRef,
  PDFString, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, PDFSignature, PDFButton,
} from "pdf-lib";
import { cm, invert, needs, ops, rgb, type Glyphs, type Names } from "./content";
import { boundsOf, collectGarbage, dictOf, flate, get, getArray, getDict, getName, getNum, nameOf, nums, resolve, streamBytes, textOf, type M, type Rect } from "./cos";
import { parsePdf } from "./crypt";
import { analyse, fallbackFile, stdGlyph, styleOf, type Analysis } from "./fontedit";
import { FontCache, FontInfo } from "./fonts";
import { openPdfjs, type PDFDocumentProxy } from "./pdfjs";
import { pageContent, Redactor, removeAnnotations, type RedactMode } from "./redact";
import { lineText, Scanner } from "./scan";
import { parseOps, writeOps } from "./lexer";
import type { Box, Component, EraseWhat, Field, FontStyle, Hit, NoteObject, Overlay, PageInfo, TextObject } from "./types";

export type { M };
const toRect = (b: Box): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });
const toBox = (r: Rect): Box => ({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 });
const hex2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
const f3 = (n: number) => (Math.round(n * 1000) / 1000).toString();

/** A ToUnicode CMap for one-byte codes. */
function toUnicode(codes: Map<string, number>): string {
  const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, "0");
  const lines = [...codes].map(([ch, c]) => `<${hex(c, 2)}> <${Array.from(ch, (u) => {
    const cp = u.codePointAt(0)!;
    if (cp < 0x10000) return hex(cp, 4);
    const v = cp - 0x10000;
    return hex(0xd800 + (v >> 10), 4) + hex(0xdc00 + (v & 0x3ff), 4);
  }).join("")}>`);
  return "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
    "/CMapName /Foaie-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n" +
    `${lines.length} beginbfchar\n${lines.join("\n")}\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
}

/**
 * Fonturile textului adăugat (Noto Sans, cu diacriticele românești), date de cine pornește motorul, și cele
 * Liberation (după nume de fișier), pentru literele pe care fontul original al unui rând editat nu le are.
 */
export type Fonts = { regular: Uint8Array; bold: Uint8Array; liberation?: (file: string) => Promise<Uint8Array> };

/** Ligatures and contextual forms off: one glyph per character, as the editor shows it. */
const PLAIN = { liga: false, clig: false, dlig: false, calt: false, rlig: false, kern: false };

type Geometry = { ctm: M; width: number; height: number };

let serial = 0;

export class Engine {
  doc!: PDFDocument;
  ctx!: PDFContext;
  /** fonts of the document, read once */
  private fc!: FontCache;
  private fonts: Fonts;
  private view: PDFDocumentProxy | null = null;
  private saved: Uint8Array | null = null;
  private embedded = new Map<string, PDFFont>();
  /** a name for this document, so the browser fonts made from it never clash with another document's */
  readonly id = `d${++serial}${Math.random().toString(36).slice(2, 6)}`;

  private constructor(fonts: Fonts) {
    this.fonts = fonts;
  }

  static async open(bytes: Uint8Array, fonts: Fonts): Promise<Engine> {
    const e = new Engine(fonts);
    await e.replace(bytes);
    return e;
  }

  /** Opens a PDF. Error messages are dictionary keys, so the interface can show them in its own language. */
  static async load(bytes: Uint8Array): Promise<PDFDocument> {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
    if (!head.includes("%PDF-")) throw new Error("error.notPdf");
    let ctx: PDFContext;
    try {
      ctx = await parsePdf(bytes);
    } catch (e) {
      if (e instanceof Error && e.message === "error.password") throw e;
      throw new Error("error.notPdf");
    }
    let doc: PDFDocument;
    try {
      const Ctor = PDFDocument as unknown as new (c: PDFContext, ignoreEncryption: boolean, updateMetadata: boolean) => PDFDocument;
      doc = new Ctor(ctx, true, false);
      doc.registerFontkit(fontkit);
      if (doc.getPageCount() < 1) throw new Error("no pages");
    } catch {
      throw new Error("error.notPdf");
    }
    ownPageAttributes(doc);
    return doc;
  }

  async replace(bytes: Uint8Array) {
    const doc = await Engine.load(bytes);
    await this.view?.loadingTask.destroy();
    this.view = null;
    this.doc = doc;
    this.ctx = doc.context;
    this.fc = new FontCache(this.ctx);
    this.embedded.clear();
    this.saved = null;
  }

  /** Called after every change: the bytes and PDF.js's view of them are out of date. */
  private touch() {
    this.saved = null;
  }

  private page(i: number): PDFDict {
    return this.doc.getPage(i).node;
  }

  /** The page's PDF space → page space (as seen: rotation and crop box applied, y down, origin top left). */
  private geometry(i: number): Geometry {
    const p = this.page(i);
    const media = nums(this.ctx, inheritedArray(this.ctx, p, "MediaBox"));
    const m = media.length === 4 ? media : [0, 0, 612, 792];
    const crop = nums(this.ctx, inheritedArray(this.ctx, p, "CropBox"));
    let [x0, y0, x1, y1] = [Math.min(m[0], m[2]), Math.min(m[1], m[3]), Math.max(m[0], m[2]), Math.max(m[1], m[3])];
    if (crop.length === 4) {
      const c = [Math.min(crop[0], crop[2]), Math.min(crop[1], crop[3]), Math.max(crop[0], crop[2]), Math.max(crop[1], crop[3])];
      const ix0 = Math.max(x0, c[0]), iy0 = Math.max(y0, c[1]), ix1 = Math.min(x1, c[2]), iy1 = Math.min(y1, c[3]);
      if (ix1 > ix0 && iy1 > iy0) [x0, y0, x1, y1] = [ix0, iy0, ix1, iy1];
    }
    const rot = ((((getNum(this.ctx, p, "Rotate", 0) | 0) % 360) + 360) % 360);
    const w = x1 - x0, h = y1 - y0;
    switch (rot) {
      case 90: return { ctm: [0, 1, 1, 0, -y0, -x0], width: h, height: w };
      case 180: return { ctm: [-1, 0, 0, 1, x1, -y0], width: w, height: h };
      case 270: return { ctm: [0, -1, -1, 0, y1, x1], width: h, height: w };
      default: return { ctm: [1, 0, 0, -1, -x0, y1], width: w, height: h };
    }
  }

  pages(): PageInfo[] {
    const out: PageInfo[] = [];
    for (let i = 0; i < this.doc.getPageCount(); i++) {
      const g = this.geometry(i);
      out.push({ width: g.width, height: g.height });
    }
    return out;
  }

  /** PDF.js's view of the current bytes (reopened after a change). */
  private async pdfjs(): Promise<PDFDocumentProxy> {
    if (this.view && this.saved) return this.view;
    const bytes = await this.save();
    await this.view?.loadingTask.destroy();
    this.view = await openPdfjs(bytes);
    return this.view;
  }

  /** Pagina ca pixeli RGBA (pentru ImageData), la `scale` pixeli pe punct, desenată de PDF.js. */
  async render(index: number, scale: number): Promise<{ width: number; height: number; pixels: Uint8ClampedArray }> {
    const view = await this.pdfjs();
    const page = await view.getPage(index + 1);
    const g = this.geometry(index);
    const width = Math.max(1, Math.ceil(g.width * scale - 0.001)), height = Math.max(1, Math.ceil(g.height * scale - 0.001));
    const viewport = page.getViewport({ scale });
    const factory = (view as unknown as { canvasFactory: { create(w: number, h: number): { canvas: unknown; context: CanvasRenderingContext2D }; destroy(c: unknown): void } }).canvasFactory;
    const cc = factory.create(width, height);
    const ctx2d = cc.context;
    ctx2d.fillStyle = "#ffffff";
    ctx2d.fillRect(0, 0, width, height);
    await page.render({ canvas: cc.canvas as HTMLCanvasElement, canvasContext: ctx2d, viewport, background: "#ffffff" } as never).promise;
    const img = ctx2d.getImageData(0, 0, width, height);
    const pixels = new Uint8ClampedArray(img.data.buffer.slice(0));
    for (let k = 3; k < pixels.length; k += 4) pixels[k] = 255;
    factory.destroy(cc);
    page.cleanup();
    return { width, height, pixels };
  }

  private scan(index: number): Scanner {
    const p = this.page(index);
    return Scanner.page(this.ctx, this.fc, pageContent(this.ctx, p), getDict(this.ctx, p, "Resources"), this.geometry(index).ctm);
  }

  /**
   * Elementele paginii, de evidențiat sub mouse: rândurile de text (cu fontul, mărimea și culoarea lor), imaginile
   * și desenele. Fundalurile cât pagina se sar: ar acoperi totul și n-ar lăsa să se aleagă nimic altceva.
   */
  components(index: number): Component[] {
    const g = this.geometry(index);
    const area = g.width * g.height;
    const s = this.scan(index);
    const out: Component[] = [];
    for (const l of s.lines) {
      const text = lineText(l);
      if (!text.trim()) continue;
      const style = styleOf(this.ctx, l.font);
      const ref = l.font.ref;
      out.push({
        kind: "text", box: toBox(l.box), text,
        font: {
          ...style, key: ref ? `${ref.objectNumber} ${ref.generationNumber} R` : "", name: l.font.baseFont.replace(/^[A-Z]{6}\+/, ""),
          spacing: round3(l.spacing), words: round3(l.words), scale: round3(l.scale),
        },
        size: round3(l.size),
        color: `#${l.color.map(hex2).join("")}`,
        origin: Math.abs(l.dir[1]) < 1e-3 && l.dir[0] > 0 ? { x: round3(l.origin[0]), y: round3(l.origin[1]) } : undefined,
      });
    }
    for (const sh of s.shapes) {
      const box = toBox(sh.box);
      if (!(box.w >= 0 && box.h >= 0) || !isFinite(box.w) || !isFinite(box.h)) continue;
      if (box.w < 0.5 && box.h < 0.5) continue;
      if (box.w * box.h > 0.9 * area) continue;
      out.push({ kind: sh.kind, box });
    }
    return out;
  }

  /** The text of a page, line by line (as the components list it). */
  text(index: number): string {
    return this.scan(index).lines.map(lineText).filter((t) => t.trim()).join("\n");
  }

  /** Rewrites a page's content without what the zones cover (redact.ts), then the black boxes if asked. */
  redact(index: number, zones: Rect[], mode: RedactMode, annotations: boolean) {
    if (!zones.length) return;
    const p = this.page(index);
    const g = this.geometry(index);
    const res = getDict(this.ctx, p, "Resources");
    const r = new Redactor(this.ctx, zones, mode, this.fc);
    const out = r.rewrite(parseOps(pageContent(this.ctx, p)), res, g.ctm, 0, new Set());
    if (out.changed) {
      p.set(PDFName.of("Contents"), this.ctx.register(flate(this.ctx.obj({}) as PDFDict, writeOps(out.ops))));
      if (out.res) p.set(PDFName.of("Resources"), out.res);
      p.delete(PDFName.of("Thumb"));
    }
    if (annotations) removeAnnotations(this.ctx, p, g.ctm, zones);
    if (mode.black) {
      const boxes = zones.map((z) => `${f3(z.x0)} ${f3(z.y0)} ${f3(z.x1 - z.x0)} ${f3(z.y1 - z.y0)} re`).join(" ");
      this.wrapContents(p, `q ${cm(invert(g.ctm))}\n0 g ${boxes} f\nQ\n`);
    }
    this.touch();
  }

  /**
   * Radiera: șterge din conținut tot ce atinge dreptunghiurile date (textul literă cu literă, pixelii imaginilor
   * de sub ele, desenele atinse întregi, după `what`), plus adnotările, câmpurile și legăturile din zonă.
   * `black`: zona rămâne acoperită cu negru (redactare clasică); radiera din editor o lasă albă.
   */
  erase(index: number, rects: Box[], what: EraseWhat, black = false) {
    this.redact(index, rects.map(toRect), {
      text: what.text, images: what.images ? "pixels" : "none", paths: what.paths ? "touched" : "none", black,
    }, true);
  }

  /** „Elimină element”: doar elementul ales (rândul de text, imaginea întreagă sau desenul), nimic din jur. */
  eraseComponent(index: number, c: Component) {
    // textul: caseta strânsă puțin pe verticală, ca rândurile vecine să nu piardă litere
    const pad = c.kind === "text" ? { x: 0.2, y: -Math.min(1, c.box.h * 0.15) } : { x: 0.6, y: 0.6 };
    const z = toRect({ x: c.box.x - pad.x, y: c.box.y - pad.y, w: c.box.w + 2 * pad.x, h: c.box.h + 2 * pad.y });
    this.redact(index, [z], {
      text: c.kind === "text", images: c.kind === "image" ? "remove" : "none", paths: c.kind === "path" ? "covered" : "none", black: false,
    }, false);
  }

  // ------------------------------------------------------------------------------------------------- paginile

  deletePage(index: number) {
    if (this.doc.getPageCount() <= 1) throw new Error("error.lastPage");
    this.doc.removePage(index);
    this.touch();
  }

  rotatePage(index: number, delta: 90 | -90 | 180) {
    const page = this.doc.getPage(index);
    const now = getNum(this.ctx, page.node, "Rotate", 0) | 0;
    page.setRotation(degrees((((now + delta) % 360) + 360) % 360));
    this.touch();
  }

  /** Mută pagina `from` pe poziția `to` (indicii de după mutare). */
  movePage(from: number, to: number) {
    if (from === to) return;
    const p = this.doc.getPage(from);
    this.doc.removePage(from);
    this.doc.insertPage(to, p);
    this.touch();
  }

  insertBlank(at: number, width: number, height: number) {
    this.doc.insertPage(at, [width, height]);
    this.touch();
  }

  /** Adaugă paginile altui PDF la sfârșit. */
  async merge(bytes: Uint8Array): Promise<number> {
    const src = await Engine.load(bytes);
    const n = src.getPageCount();
    const pages = await this.doc.copyPages(src, [...Array(n).keys()]);
    for (const p of pages) this.doc.addPage(p);
    this.touch();
    return n;
  }

  /** Split / extract: a new PDF with only these pages, in this order (inherited size and rotation kept). */
  async extract(pages: number[]): Promise<Uint8Array> {
    const n = this.doc.getPageCount();
    if (!pages.length || pages.some((p) => p < 0 || p >= n)) throw new Error("error.noPages");
    const out = await PDFDocument.create({ updateMetadata: false });
    const copied = await out.copyPages(this.doc, pages);
    for (const p of copied) out.addPage(p);
    return out.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: Infinity });
  }

  /**
   * Images to PDF: one page per JPG/PNG, the image filling the page. JPEG data is embedded as is (no re-encoding,
   * so no quality loss), PNG losslessly; the camera's EXIF orientation is applied with the placement matrix, since
   * PDF viewers ignore EXIF. Pages are at most A4-sized (portrait or landscape) and never upscaled.
   */
  static async fromImages(images: Uint8Array[]): Promise<Uint8Array> {
    if (!images.length) throw new Error("error.badImage");
    const doc = await PDFDocument.create({ updateMetadata: false });
    for (const bytes of images) {
      let img;
      try {
        if (bytes[0] === 0xff && bytes[1] === 0xd8) img = await doc.embedJpg(bytes);
        else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) img = await doc.embedPng(bytes);
        else throw new Error("format");
      } catch {
        throw new Error("error.badImage");
      }
      const o = jpegOrientation(bytes);
      const turned = o >= 5;
      const iw = turned ? img.height : img.width, ih = turned ? img.width : img.height;
      const k = Math.min(1, 595 / Math.min(iw, ih), 842 / Math.max(iw, ih));
      const W = Math.round(iw * k * 100) / 100, H = Math.round(ih * k * 100) / 100;
      const m = orientationMatrix(o, W, H).map((v) => +v.toFixed(3)).join(" ");
      const page = doc.addPage([W, H]);
      const nm = page.node.newXObject("Im", img.ref);
      const content = doc.context.flateStream(`q ${m} cm ${nm.asString()} Do Q`);
      page.node.set(PDFName.of("Contents"), doc.context.register(content));
    }
    return doc.save({ useObjectStreams: true, addDefaultPage: false, objectsPerTick: Infinity });
  }

  // ------------------------------------------------------------------------------------- obiectele adăugate

  private async font(key: string, bytes: () => Promise<Uint8Array>): Promise<PDFFont> {
    let f = this.embedded.get(key);
    if (!f) {
      f = await this.doc.embedFont(await bytes(), { subset: true, features: PLAIN });
      this.embedded.set(key, f);
    }
    return f;
  }

  private liberation(style: FontStyle): Promise<PDFFont> {
    const file = fallbackFile(style);
    return this.font(file, async () => {
      if (!this.fonts.liberation) throw new Error("no fallback fonts");
      return this.fonts.liberation(file);
    });
  }

  /**
   * Scrie obiectele adăugate (desen, forme, text, imagini, acoperire) în conținutul paginilor, ca parte din pagină,
   * nu ca adnotări: arată la fel în orice program și la tipar.
   */
  async bake(overlays: Overlay[]) {
    const byPage = new Map<number, Overlay[]>();
    for (const o of overlays) byPage.set(o.page, [...(byPage.get(o.page) ?? []), o]);
    let n = 0;
    for (const [index, all] of byPage) {
      if (index < 0 || index >= this.doc.getPageCount()) continue;
      const page = this.page(index);
      const g = this.geometry(index);
      // comments become real Text annotations (sticky notes), listed by every viewer; the rest is page content
      for (const o of all) if (o.kind === "note") this.addNote(index, o);
      const list = all.filter((o) => o.kind !== "note");
      if (!list.length) continue;
      const res = this.ownResources(page);
      const parts: string[] = [];
      for (const o of list) {
        const need = needs(o);
        const names: Names = {};
        if (need.alpha) {
          const gs = this.ctx.obj({ Type: "ExtGState", CA: need.alpha.a, ca: need.alpha.a, ...(need.alpha.multiply ? { BM: "Multiply" } : {}) });
          names.gs = this.addRes(res, "ExtGState", `FoaieGs${++n}`, this.ctx.register(gs));
        }
        let glyphs: Glyphs | undefined;
        if (o.kind === "text" && o.font) {
          const r = await this.origText(res, o);
          if (r) { names.font = r.first; names.runs = r.runs; names.textState = r.state; }
        }
        if (need.fonts?.length && !names.runs) {
          const used = new Map<boolean, PDFFont>();
          for (const kind of need.fonts) {
            const bold = kind === "bold";
            const font = await this.font(bold ? "noto-bold" : "noto", async () => (bold ? this.fonts.bold : this.fonts.regular));
            const name = this.addRes(res, "Font", bold ? "FoaieB" : "FoaieR", font.ref, true);
            used.set(bold, font);
            // `font` is the object's main font (a bold text has only bold); `fontBold` the second one, if any
            if (!names.font) names.font = name; else names.fontBold = name;
          }
          glyphs = (s, bold) => {
            const font = used.get(bold) ?? used.values().next().value!;
            const hx = font.encodeText(s).asString().replace(/[<>]/g, "");
            const out: number[] = [];
            for (let k = 0; k + 4 <= hx.length; k += 4) out.push(parseInt(hx.slice(k, k + 4), 16));
            return out;
          };
        }
        if (need.image && o.kind === "image") {
          const b = o.bytes;
          const img = b[0] === 0xff && b[1] === 0xd8 ? await this.doc.embedJpg(b) : await this.doc.embedPng(b);
          names.image = this.addRes(res, "XObject", `FoaieIm${++n}`, img.ref);
        }
        parts.push(ops(o, names, glyphs));
      }
      const ours = `q ${cm(invert(g.ctm))}\n${parts.join("\n")}\nQ\n`;
      this.wrapContents(page, ours);
    }
    this.touch();
  }

  /**
   * An edited line in its original font: the letters the font has are written with it (same font object, so the
   * same BaseFont, program and widths); the others with the closest Liberation font. For a standard-14 font that
   * is not embedded, letters its metrics have but its encoding lacks (ș, Ș…) go through a sibling font object with
   * the same BaseFont and an encoding that has them.
   */
  private async origText(res: PDFDict, o: TextObject): Promise<{ first: string; runs: (line: string) => string; state: string } | null> {
    const of = o.font!;
    const m = /^(\d+) (\d+) R$/.exec(of.key);
    const info = m ? this.fc.get(PDFRef.of(Number(m[1]), Number(m[2]))) : undefined;
    const a: Analysis | undefined = info ? analyse(this.ctx, info, "") : undefined;
    const fallback = await this.liberation(of);
    let fb = "";
    const fbName = () => (fb ||= this.addRes(res, "Font", "FoaieL", fallback.ref, true));
    const origName = info?.ref ? this.addRes(res, "Font", "FoaieO", info.ref, true) : "";
    let sibling: { dict: PDFDict; name: string; codes: Map<string, number>; widths: number[] } | null = null;
    const siblingCode = (ch: string, glyph: { name: string; width: number }): number => {
      if (!sibling) {
        const dict = this.ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: info!.baseFont, Encoding: { Type: "Encoding", Differences: [] } }) as PDFDict;
        sibling = { dict, name: this.addRes(res, "Font", "FoaieS", this.ctx.register(dict)), codes: new Map(), widths: [] };
      }
      let c = sibling.codes.get(ch);
      if (c === undefined) {
        c = sibling.codes.size + 1;
        if (c >= 32) c++;
        sibling.codes.set(ch, c);
        const diff = (sibling.dict.get(PDFName.of("Encoding")) as PDFDict).get(PDFName.of("Differences")) as PDFArray;
        diff.push(PDFNumber.of(c));
        diff.push(PDFName.of(glyph.name));
        sibling.widths[c] = glyph.width;
        const first = 1, last = Math.max(...sibling.codes.values());
        sibling.dict.set(PDFName.of("FirstChar"), PDFNumber.of(first));
        sibling.dict.set(PDFName.of("LastChar"), PDFNumber.of(last));
        sibling.dict.set(PDFName.of("Widths"), this.ctx.obj(Array.from({ length: last - first + 1 }, (_, k) => sibling!.widths[k + first] ?? 0)));
        // glyph names alone are read back as older code points (tcommaaccent as ţ): the exact letters are given
        sibling.dict.set(PDFName.of("ToUnicode"), this.ctx.register(this.ctx.flateStream(toUnicode(sibling.codes))));
      }
      return c;
    };
    const size = f3(o.size);
    const runs = (line: string): string => {
      type Run = { font: string; hex: string };
      const out: Run[] = [];
      const push = (font: string, hex: string) => {
        const last = out[out.length - 1];
        if (last && last.font === font) last.hex += hex; else out.push({ font, hex });
      };
      for (const ch of Array.from(line)) {
        const known = a?.chars.get(ch);
        if (known && origName && (known.gid === undefined || known.gid > 0)) {
          push(origName, Array.from(known.code.bytes, (b) => b.toString(16).padStart(2, "0")).join(""));
          continue;
        }
        const sg = info?.std && origName ? stdGlyph(info.std, ch) : undefined;
        if (sg) {
          const c = siblingCode(ch, sg);
          push(sibling!.name, c.toString(16).padStart(2, "0"));
          continue;
        }
        push(fbName(), fallback.encodeText(ch).asString().replace(/[<>]/g, ""));
      }
      return out.map((r) => `/${r.font} ${size} Tf <${r.hex}> Tj`).join(" ");
    };
    const state = `${f3(of.spacing)} Tc ${f3(of.words)} Tw ${f3((of.scale || 1) * 100)} Tz`;
    return { first: origName || fbName(), runs, state };
  }

  /** Resursele proprii ale paginii: o copie, ca nimic din ce adăugăm să nu ajungă pe alte pagini care le împart. */
  private ownResources(page: PDFDict): PDFDict {
    const cur = getDict(this.ctx, page, "Resources");
    const res = this.ctx.obj({}) as PDFDict;
    if (cur) for (const [k, v] of cur.entries()) res.set(k, v);
    page.set(PDFName.of("Resources"), res);
    return res;
  }

  /** Adds `ref` under a fresh name in a resource category (copied first, it may be shared); returns the name. */
  private addRes(res: PDFDict, cat: string, prefix: string, ref: PDFObject, reuse = false): string {
    let sub = getDict(this.ctx, res, cat);
    const copy = this.ctx.obj({}) as PDFDict;
    if (sub) for (const [k, v] of sub.entries()) copy.set(k, v);
    sub = copy;
    res.set(PDFName.of(cat), sub);
    if (reuse) for (const [k, v] of sub.entries()) if (v === ref || (v instanceof PDFRef && ref instanceof PDFRef && v.tag === ref.tag)) return k.decodeText();
    let name = prefix;
    for (let k = 1; sub.has(PDFName.of(name)); k++) name = `${prefix}${k}`;
    sub.set(PDFName.of(name), ref);
    return name;
  }

  /** Conținutul vechi între `q`/`Q` (ca starea lui grafică să nu se scurgă în al nostru), apoi al nostru. */
  private wrapContents(page: PDFDict, ours: string) {
    const old = resolve(this.ctx, page.get(PDFName.of("Contents")));
    const arr = this.ctx.obj([]) as PDFArray;
    arr.push(this.ctx.register(this.ctx.stream("q\n")));
    if (old instanceof PDFArray) for (const v of old.asArray()) arr.push(v);
    else if (old) arr.push(page.get(PDFName.of("Contents"))!);
    arr.push(this.ctx.register(this.ctx.flateStream("\nQ\n" + ours)));
    page.set(PDFName.of("Contents"), arr);
  }

  /** A box in page space (as seen, y down) as a rectangle in the page's PDF user space, for annotations. */
  pdfRect(index: number, b: Box): [number, number, number, number] {
    const [a, bb, c, d, e, f] = invert(this.geometry(index).ctm);
    const pt = (x: number, y: number) => [a * x + c * y + e, bb * x + d * y + f];
    const [x1, y1] = pt(b.x, b.y);
    const [x2, y2] = pt(b.x + b.w, b.y + b.h);
    return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  }

  /** A sticky note (Text annotation) with the comment, its icon's top-left corner at `o.at`, drawn as a speech bubble. */
  private addNote(index: number, o: NoteObject) {
    const page = this.page(index);
    const rect = this.pdfRect(index, { x: o.at.x, y: o.at.y, w: 20, h: 20 });
    const [r, g, b] = rgb(o.color);
    const ap = this.ctx.flateStream(
      `q 1 w 0.357 0.259 0.071 RG ${f3(r)} ${f3(g)} ${f3(b)} rg 2 19 m 18 19 l 20 17 l 20 9 l 18 7 l 9 7 l 4 2 l 4 7 l 2 7 l 0 9 l 0 17 l h B 6 14 m 16 14 l 6 11 m 13 11 l S Q`,
      { Type: "XObject", Subtype: "Form", BBox: [0, 0, 20, 20] },
    );
    const annot = this.ctx.obj({
      Type: "Annot", Subtype: "Text", Rect: rect, Contents: PDFHexString.fromText(o.text), Name: "Comment",
      C: [r, g, b], F: 28, NM: PDFString.of(`foaie-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`),
      M: PDFString.fromDate(new Date()), AP: { N: this.ctx.register(ap) },
    });
    const ref = this.ctx.register(annot);
    (annot as PDFDict).set(PDFName.of("P"), this.doc.getPage(index).ref);
    const annots = getArray(this.ctx, page, "Annots");
    const list = this.ctx.obj([]) as PDFArray;
    if (annots) for (const v of annots.asArray()) list.push(v);
    list.push(ref);
    page.set(PDFName.of("Annots"), list);
  }

  // ------------------------------------------------------------------------------------------- search

  /**
   * Every occurrence of `query` in the document's text (case-insensitive; ş/ţ with cedilla match ș/ț), as boxes in
   * page space, one per line the match runs over. At most `max` hits per page.
   */
  search(query: string, max = 200): Hit[] {
    const norm = (s: string) => s.toLocaleLowerCase("ro").replace(/ş/g, "ș").replace(/ţ/g, "ț");
    const q = norm(query.trim().replace(/\s+/g, " "));
    if (!q) return [];
    const out: Hit[] = [];
    for (let i = 0; i < this.doc.getPageCount(); i++) {
      const chars: { ch: string; box: Rect | null; line: number }[] = [];
      this.scan(i).lines.forEach((l, li) => {
        if (!lineText(l).trim()) return;
        if (chars.length) chars.push({ ch: " ", box: null, line: -1 });
        for (const c of l.chars) for (const ch of Array.from(norm(c.ch))) chars.push({ ch: /\s/.test(ch) ? " " : ch, box: c.ch.trim() ? c.box : null, line: li });
      });
      // collapse runs of spaces, as the query's were
      const flat = chars.filter((c, k) => !(c.ch === " " && chars[k - 1]?.ch === " "));
      const text = flat.map((c) => c.ch).join("");
      let at = 0, hits = 0;
      while (hits < max) {
        const k = text.indexOf(q, at);
        if (k < 0) break;
        const byLine = new Map<number, Rect>();
        for (let j = k; j < k + q.length; j++) {
          const c = flat[j];
          if (!c.box || c.line < 0) continue;
          const cur = byLine.get(c.line);
          byLine.set(c.line, cur ? { x0: Math.min(cur.x0, c.box.x0), y0: Math.min(cur.y0, c.box.y0), x1: Math.max(cur.x1, c.box.x1), y1: Math.max(cur.y1, c.box.y1) } : c.box);
        }
        if (byLine.size) { out.push({ page: i, boxes: [...byLine.values()].map(toBox) }); hits++; }
        at = k + Math.max(1, q.length);
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------------------------- forms

  private widgets(index: number): PDFDict[] {
    const a = getArray(this.ctx, this.page(index), "Annots");
    return (a?.asArray() ?? []).map((x) => dictOf(this.ctx, x)).filter((d): d is PDFDict => Boolean(d) && getName(this.ctx, d, "Subtype") === "Widget");
  }

  /** Whether the document has any AcroForm fields at all (to offer form filling). */
  hasForm(): boolean {
    for (let i = 0; i < this.doc.getPageCount(); i++) if (this.widgets(i).length) return true;
    return false;
  }

  /** The field a widget belongs to (the widget itself when they are merged) and its inherited attributes. */
  private fieldOf(w: PDFDict) {
    const ctx = this.ctx;
    const chain: PDFDict[] = [];
    for (let d: PDFDict | undefined = w; d && chain.length < 32; d = getDict(ctx, d, "Parent")) chain.push(d);
    const attr = (k: string) => { for (const d of chain) { const v = get(ctx, d, k); if (v !== undefined) return v; } return undefined; };
    const field = w.has(PDFName.of("T")) || !getDict(ctx, w, "Parent") ? w : getDict(ctx, w, "Parent")!;
    const name = chain.map((d) => textOf(get(ctx, d, "T"))).filter((t): t is string => Boolean(t)).reverse().join(".");
    return { field, attr, name, label: textOf(attr("TU")) ?? "" };
  }

  /** The form fields of a page, with their current values. */
  fields(index: number): Field[] {
    const g = this.geometry(index);
    return this.widgets(index).map((w, i) => {
      const { attr, name, label } = this.fieldOf(w);
      const ft = nameOf(attr("FT"));
      const ff = (attr("Ff") as PDFNumber | undefined)?.asNumber?.() ?? 0;
      const type: Field["type"] = ft === "Tx" ? "text" : ft === "Ch" ? "choice" : ft === "Sig" ? "signature"
        : ft === "Btn" ? (ff & (1 << 16) ? "button" : ff & (1 << 15) ? "radio" : "checkbox") : "button";
      const v = attr("V");
      let value = "";
      if (type === "checkbox" || type === "radio") value = nameOf(v) ?? "Off";
      else if (v instanceof PDFArray) value = textOf(resolve(this.ctx, v.get(0))) ?? "";
      else value = textOf(v) ?? nameOf(v) ?? "";
      const as = getName(this.ctx, w, "AS");
      const on = (type === "checkbox" || type === "radio") && as !== undefined ? as !== "Off" : (type === "checkbox" || type === "radio") && value !== "" && value !== "Off";
      const opt = attr("Opt");
      const options = type === "choice" && opt instanceof PDFArray ? opt.asArray().map((x) => {
        const r = resolve(this.ctx, x);
        return r instanceof PDFArray ? textOf(resolve(this.ctx, r.get(1))) ?? "" : textOf(r) ?? "";
      }) : [];
      const r = nums(this.ctx, getArray(this.ctx, w, "Rect"));
      const box = r.length === 4 ? toBox(boundsOf(g.ctm, Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3]))) : { x: 0, y: 0, w: 0, h: 0 };
      return {
        page: index, index: i, name: name || label, type, box, value, on, options,
        multiline: type === "text" && (ff & (1 << 12)) !== 0, readOnly: (ff & 1) !== 0,
      };
    });
  }

  /**
   * Fills one field: text and choice fields take a string, checkboxes and radio buttons a boolean. Read-only,
   * signature and push-button fields are left alone. The field's appearance is drawn again (with Noto Sans, so
   * Romanian letters show), so the value shows in every viewer.
   */
  async setField(index: number, widget: number, value: string | boolean) {
    const w = this.widgets(index)[widget];
    if (!w) throw new Error("error.field");
    const { field, attr } = this.fieldOf(w);
    const ff = (attr("Ff") as PDFNumber | undefined)?.asNumber?.() ?? 0;
    if (ff & 1) throw new Error("error.field");
    const form = this.doc.getForm();
    const f = form.getFields().find((x) => x.acroField.dict === field || x.acroField.getWidgets().some((wd) => wd.dict === w));
    if (!f || f instanceof PDFSignature || f instanceof PDFButton) throw new Error("error.field");
    const noto = await this.font("noto", async () => this.fonts.regular);
    try {
      if (f instanceof PDFTextField) { f.setText(String(value)); f.updateAppearances(noto); }
      else if (f instanceof PDFDropdown || f instanceof PDFOptionList) { f.select(String(value)); f.updateAppearances(noto); }
      else if (f instanceof PDFCheckBox) { if (value) f.check(); else f.uncheck(); }
      else if (f instanceof PDFRadioGroup) {
        const n = getDict(this.ctx, getDict(this.ctx, w, "AP"), "N");
        const onName = n ? [...n.keys()].map((k) => k.decodeText()).find((k) => k !== "Off") : undefined;
        if (value && onName) {
          // the widget's own on-state; pdf-lib selects by export value, which is the on-state's name
          const opts = f.getOptions();
          const opt = opts.find((o) => o === onName) ?? opts[f.acroField.getWidgets().findIndex((wd) => wd.dict === w)];
          if (opt !== undefined) f.select(opt);
        } else if (!value) f.clear();
      } else throw new Error("error.field");
    } catch (e) {
      if (e instanceof Error && e.message === "error.field") throw e;
      throw new Error("error.field");
    }
    this.touch();
  }

  async save(): Promise<Uint8Array> {
    if (this.saved) return this.saved.slice();
    await this.doc.flush();
    collectGarbage(this.ctx);
    const bytes = await this.doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: Infinity });
    this.saved = bytes;
    // PDF.js's view of the old bytes is now stale
    if (this.view) { const v = this.view; this.view = null; await v.loadingTask.destroy(); }
    return bytes.slice();
  }

  /** What the font of an edited line needs in the browser: a font file made from the PDF's own (or none). */
  webFont(key: string): { family: string; data?: Uint8Array; std?: string } {
    const m = /^(\d+) (\d+) R$/.exec(key);
    const info = m ? this.fc.get(PDFRef.of(Number(m[1]), Number(m[2]))) : undefined;
    if (!info) return { family: "" };
    const family = `FoaieO-${this.id}-${m![1]}-${m![2]}`;
    const a = analyse(this.ctx, info, family);
    return { family: a.web ? family : "", data: a.web, std: info.std };
  }

  /** The font of a component's key, for tests and tools: its BaseFont. */
  fontInfo(key: string): FontInfo | undefined {
    const m = /^(\d+) (\d+) R$/.exec(key);
    return m ? this.fc.get(PDFRef.of(Number(m[1]), Number(m[2]))) : undefined;
  }

  async close() {
    await this.view?.loadingTask.destroy();
    this.view = null;
  }
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** The raw (unresolved) value of an inheritable page attribute. */
function inheritedRaw(ctx: PDFContext, page: PDFDict, key: string): PDFObject | undefined {
  let node: PDFDict | undefined = page;
  for (let i = 0; node && i < 64; i++) {
    const v = node.get(PDFName.of(key));
    if (v !== undefined) return v;
    node = dictOf(ctx, node.get(PDFName.of("Parent")));
  }
  return undefined;
}

function inheritedArray(ctx: PDFContext, page: PDFDict, key: string): PDFArray | undefined {
  const v = resolve(ctx, inheritedRaw(ctx, page, key));
  return v instanceof PDFArray ? v : undefined;
}

/**
 * Every page gets its inheritable attributes (Resources, MediaBox, CropBox, Rotate) as its own, so moving,
 * removing or copying pages never loses what they inherited from the page tree.
 */
function ownPageAttributes(doc: PDFDocument) {
  const ctx = doc.context;
  for (const p of doc.getPages()) {
    for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"]) {
      if (p.node.get(PDFName.of(key)) !== undefined) continue;
      const v = inheritedRaw(ctx, p.node, key);
      if (v !== undefined) p.node.set(PDFName.of(key), v);
    }
    if (p.node.get(PDFName.of("MediaBox")) === undefined) p.node.set(PDFName.of("MediaBox"), ctx.obj([0, 0, 612, 792]));
  }
}

/** A search hit's quad (four corners, any rotation) as the box around it. */
export function quadBox(q: number[]): Box {
  const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * The EXIF orientation of a JPEG (1–8; 1 = upright, also for PNGs and anything unreadable). Phone photos are often
 * stored sideways with this tag telling viewers how to turn them.
 */
export function jpegOrientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const marker = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    // APP1 starting with the "Exif" signature
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10, le = b[t] === 0x49;
      const u16 = (p: number) => (le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]);
      const u32 = (p: number) => (le ? u16(p) + u16(p + 2) * 65536 : u16(p) * 65536 + u16(p + 2));
      const ifd = t + u32(t + 4);
      const count = u16(ifd);
      for (let e = 0; e < count; e++) {
        const at = ifd + 2 + e * 12;
        if (at + 10 > b.length) break;
        if (u16(at) === 0x0112) {
          const v = u16(at + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    if (marker === 0xda) break; // image data starts: no EXIF before it
    i += 2 + len;
  }
  return 1;
}

/** Maps the image's unit square onto a W×H page (PDF space, y up) so the photo shows the way EXIF says. */
export function orientationMatrix(o: number, W: number, H: number): M {
  switch (o) {
    case 2: return [-W, 0, 0, H, W, 0];
    case 3: return [-W, 0, 0, -H, W, H];
    case 4: return [W, 0, 0, -H, 0, H];
    case 5: return [0, -H, -W, 0, W, H];
    case 6: return [0, -H, W, 0, 0, H];
    case 7: return [0, H, W, 0, 0, 0];
    case 8: return [0, H, -W, 0, W, 0];
    default: return [W, 0, 0, H, 0, 0];
  }
}

export { streamBytes };
