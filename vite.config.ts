import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP, BASE_PATH, DONATE_URL, HUB_LANGS, SITE, TAGLINE, type HubLang } from "./src/config";
import { t, type Key } from "./src/i18n";
import { hubPage, hubPath } from "./src/hub/page";
import { ht } from "./src/hub/texts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * The brand and the default-language strings are written into the static HTML and the web app manifest at build
 * time, from config.ts and the English dictionary, so they exist in one place and show up before any script runs.
 */
function brand(isApp: boolean, base: string): Plugin {
  const manifest = JSON.stringify({
    name: t("pdf.appName", {}, "en"),
    short_name: "PDF Unlocked",
    description: t("pdf.description", {}, "en"),
    lang: "en",
    id: `${base}pdf/`,
    start_url: `${base}pdf/`,
    scope: `${base}pdf/`,
    display: "standalone",
    background_color: "#f6f3ec",
    theme_color: "#f6f3ec",
    icons: [
      { src: `${base}icon-192.png`, sizes: "192x192", type: "image/png" },
      { src: `${base}icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any maskable" },
    ],
    file_handlers: [{ action: `${base}pdf/`, accept: { "application/pdf": [".pdf"] } }],
  }, null, 2);
  const name = isApp ? APP.name : SITE.name;
  const vars: Record<string, string> = { brand: name, tagline: TAGLINE.en, url: SITE.url };
  return {
    name: "brand",
    transformIndexHtml: (html) => {
      const out = html.replace(/\{\{(t:)?([\w.]+)\}\}/g, (m, isKey: string | undefined, k: string) =>
        esc(isKey ? t(k as Key, {}, "en").replaceAll(SITE.name, name) : vars[k] ?? m));
      // the app has no web manifest or canonical URL: it is not a page of the site
      return isApp ? out.replace(/\s*<link rel="(manifest|canonical)"[^>]*>/g, "") : out;
    },
    configureServer(server) {
      server.middlewares.use(`${base}pdf/manifest.webmanifest`, (_req, res) => {
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(manifest);
      });
    },
    generateBundle() {
      if (!isApp) this.emitFile({ type: "asset", fileName: "pdf/manifest.webmanifest", source: manifest });
    },
    writeBundle(opts) {
      if (!isApp || !opts.dir) return;
      // the app opens straight into the editor: Capacitor loads index.html from the bundle root;
      // the service worker is for the website only
      renameSync(join(opts.dir, "pdf/index.html"), join(opts.dir, "index.html"));
      rmSync(join(opts.dir, "pdf"), { recursive: true, force: true });
      rmSync(join(opts.dir, "sw.js"), { force: true });
    },
  };
}

/**
 * One page per hub language, written after the build from the English hub page: the language's lang, title,
 * description and canonical address, links to every language version, and the hub itself already in that language
 * (the page script only adds behaviour). English stays at the site root; the other languages go in their folder.
 * The service worker gets the list of these pages, to keep them for offline use.
 */
function hubPages(base: string): Plugin {
  const abs = (lang: HubLang) => SITE.url.replace(/\/unlocked$/, "") + hubPath(base, lang);
  const alternates = [
    ...HUB_LANGS.map((l) => `<link rel="alternate" hreflang="${l.id}" href="${abs(l.id)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${abs("en")}" />`,
  ].join("\n    ");
  return {
    name: "hub-pages",
    apply: "build",
    writeBundle(opts) {
      if (!opts.dir) return;
      const src = readFileSync(join(opts.dir, "index.html"), "utf8");
      for (const l of HUB_LANGS) {
        const title = esc(ht(l.id, "hub.title"));
        const html = src
          .replace(/<html lang="[^"]*"/, `<html lang="${l.id}"`)
          .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
          .replace(/(<meta name="description" content=")[^"]*"/, `$1${esc(ht(l.id, "hub.description"))}"`)
          .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${abs(l.id)}" />\n    ${alternates}`)
          .replace(/<div id="hub"><\/div>/, `<div id="hub">${hubPage(l.id, base, Boolean(DONATE_URL))}</div>`)
          .replace(/(<noscript><p[^>]*>)[\s\S]*?(<\/p><\/noscript>)/, `$1${title} · <a href="${hubPath(base, l.id)}pdf/">PDF Unlocked</a>$2`);
        const dir = join(opts.dir, l.path);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "index.html"), html);
      }
      // the editor, the same way: one page per language at <language>/pdf/, the script then runs in that language
      const pdfSrc = readFileSync(join(opts.dir, "pdf/index.html"), "utf8");
      const pdfAbs = (lang: HubLang) => abs(lang) + "pdf/";
      const pdfAlternates = [
        ...HUB_LANGS.map((l) => `<link rel="alternate" hreflang="${l.id}" href="${pdfAbs(l.id)}" />`),
        `<link rel="alternate" hreflang="x-default" href="${pdfAbs("en")}" />`,
      ].join("\n    ");
      for (const l of HUB_LANGS) {
        const html = pdfSrc
          .replace(/<html lang="[^"]*"/, `<html lang="${l.id}"`)
          .replace(/<title>[^<]*<\/title>/, `<title>${esc(ht(l.id, "pdf.title"))}</title>`)
          .replace(/(<meta name="description" content=")[^"]*"/, `$1${esc(ht(l.id, "pdf.description"))}"`)
          .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${pdfAbs(l.id)}" />\n    ${pdfAlternates}`)
          .replace(/<div id="root"><\/div>/, `<div id="root"></div>\n    <noscript><h1>${esc(ht(l.id, "web.h1a"))} ${esc(ht(l.id, "web.h1b"))}</h1><p>${esc(ht(l.id, "web.lead"))}</p></noscript>`);
        const dir = join(opts.dir, l.path, "pdf");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "index.html"), html);
      }
      const sw = join(opts.dir, "sw.js");
      const pages = JSON.stringify(HUB_LANGS.filter((l) => l.path).flatMap((l) => [l.path, l.path + "pdf/"]));
      const first = [src, pdfSrc]
        .flatMap((h) => [...h.matchAll(/(?:src|href)="([^"]+\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))
        // and every language's dictionary, so the editor switches language offline too
        .concat(readdirSync(join(opts.dir, "assets"))
          .filter((f) => HUB_LANGS.some((l) => l.path && new RegExp(`^${l.id}-[\\w-]+\\.js$`).test(f))
            // and the plate's fonts, so the hub looks the same offline in every language
            || (/^(im-fell-english|kalam|old-standard-tt|caveat)-/.test(f) && f.endsWith(".woff2") && !/vietnamese|devanagari|-700-/.test(f)))
          .map((f) => `${base}assets/${f}`));
      writeFileSync(sw, readFileSync(sw, "utf8")
        .replace("const LANG_PAGES = [];", `const LANG_PAGES = ${pages};`)
        .replace("const ASSETS = [];", `const ASSETS = ${JSON.stringify([...new Set(first)])};`));
    },
  };
}

/**
 * PDF.js's data files, served next to the page: the character maps of CJK fonts, the Foxit fonts it draws
 * non-embedded Times, Courier, Symbol and Dingbats with (Helvetica comes from our Liberation Sans, see
 * public/fonts/liberation), and the WebAssembly decoders of JBIG2, JPEG 2000 and ICC colours. Only files under
 * permissive licences are taken (their licence files go along); PDF.js's own copy of Liberation Sans and its
 * JavaScript engine for form scripts are left out.
 */
function pdfjsAssets(base: string): Plugin {
  const root = here("node_modules/pdfjs-dist/");
  const pick: Record<string, (f: string) => boolean> = {
    cmaps: (f) => f.endsWith(".bcmap") || f === "LICENSE",
    standard_fonts: (f) => f.startsWith("Foxit") || f === "LICENSE_FOXIT",
    wasm: (f) => /^(jbig2|openjpeg|qcms_bg)\.wasm$/.test(f) || /^LICENSE_(PDFJS_)?(JBIG2|OPENJPEG|QCMS)$/.test(f),
  };
  const files = Object.entries(pick).flatMap(([dir, ok]) => readdirSync(root + dir).filter(ok).map((f) => `${dir}/${f}`));
  return {
    name: "pdfjs-assets",
    configureServer(server) {
      server.middlewares.use(`${base}pdfjs/`, (req, res, next) => {
        const f = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\//, "");
        if (!files.includes(f)) return next();
        res.setHeader("Content-Type", f.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
        res.end(readFileSync(root + f));
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: "asset", fileName: `pdfjs/${f}`, source: readFileSync(root + f) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isApp = mode === "app";
  // the website lives under /unlocked/ of mindgearsoftware.com; the app bundle is loaded from its own root
  const base = isApp ? "/" : BASE_PATH;
  return {
    base,
    plugins: [react(), brand(isApp, base), pdfjsAssets(base), ...(isApp ? [] : [hubPages(base)])],
    define: { __APP__: JSON.stringify(isApp) },
    // the worker is an ES module (it imports the engine and PDF.js on demand)
    worker: { format: "es" },
    build: {
      target: "es2022",
      // the site: the hub listing the tools at its root, the PDF editor under pdf/; assets are shared under assets/
      // the app build (`--mode app`, into dist-app/ for Capacitor) has only the editor
      outDir: isApp ? "dist-app" : "dist",
      rollupOptions: {
        input: (isApp ? { pdf: here("pdf/index.html") } : { hub: here("index.html"), pdf: here("pdf/index.html") }) as Record<string, string>,
      },
    },
    test: { environment: "node" },
  };
});
