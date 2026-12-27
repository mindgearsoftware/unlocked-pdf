# MindGear Unlocked

Free tools that run fully in the browser. Files never leave your device: no account, no upload, no tracking.

The first tool is PDF Unlocked, a PDF editor. Try it at https://mindgearsoftware.com/unlocked/.

![The Unlocked gallery](docs/screenshots/gallery.png)

![The PDF editor](docs/screenshots/editor.png)

<img src="docs/screenshots/gallery-phone.png" alt="The gallery on a phone" width="300">

## What the PDF editor does

- Edit text in place, in the PDF's own font, size and colour, and edit or replace images.
- Real redaction: what you black out or erase is removed from the file, so it can't be copied, searched or recovered.
- Add text, drawings, highlights, shapes, arrows, tables, notes, images and a hand-drawn signature.
- Sign with a digital certificate (.p12 or .pfx). The certificate stays on your device.
- Rotate, reorder, extract and delete pages, add blank pages, merge several PDFs, add page numbers.
- Make a PDF from JPG or PNG images.
- Fill in PDF forms and search the text.
- Undo and redo for every change, keyboard shortcuts, zoom.
- Install it as an app (PWA) and use it offline after the first visit.

Opening a PDF reads it in a Web Worker in your browser. Nothing is sent to a server.

## Languages

The site and the editor are available in 11 languages: English, Romanian, Bulgarian, Czech, Slovak, Polish, Hungarian,
Croatian, Slovenian, Serbian and Ukrainian. Strings live in `src/i18n/`, one file per language; a test checks that
every dictionary has the same keys and placeholders.

## Build it locally

You need Node.js 20 or newer.

```
npm ci
npm run dev        # http://localhost:5173/unlocked/ (gallery) and /unlocked/pdf/ (editor)
npm test           # engine and i18n tests, in Node
npm run build      # static site in dist/
```

`dist/` is a static site that any file host can serve under `/unlocked/`. The server must send `.wasm` files as
`application/wasm`.

An Android build (Capacitor) is in progress in `android/` and has not been released yet. To try it, run `npm run build:app` and then Gradle in `android/`; it needs the Android SDK.
`app.config.json` holds the app's name, id, and Google's test ad units. You need your own signing key for a release build.

End-to-end tests run in Chrome with Playwright, for example `node e2e/unlocked.mjs dist <screenshots folder> <where to write the sample PDF>`
after `npm run build`.

## How it is built

- `src/engine/`: the PDF engine, with no UI. [PDF.js](https://mozilla.github.io/pdf.js/) draws the pages,
  [pdf-lib](https://pdf-lib.js.org) reads and writes the file, and our own code handles redaction, text lines and
  editing in the original font. See `docs/motor.md` (in Romanian).
- `src/worker.ts`: the open document and its undo history, in a Web Worker.
- `src/App.tsx`, `src/ui/`: the editor (React + TypeScript). `src/hub/`: the gallery page (plain TypeScript).
- `src/config.ts`: brand, site URL, gallery entries and the donation link.
- `public/sw.js`: the service worker that keeps the site available offline.

## Support

The tools are free. If they saved you a subscription, you can support the work on
[Liberapay](https://liberapay.com/MindGear/donate) or GitHub Sponsors.

## License

Copyright (C) 2026 MindGear Software.

MindGear Unlocked is free software under the GNU Affero General Public License, version 3 or later
(`AGPL-3.0-or-later`). See `LICENSE` and `NOTICE`. Third-party libraries and fonts are listed in
`THIRD_PARTY_LICENSES.md`.

Contributions are welcome: see `CONTRIBUTING.md`. To report a security problem, see `SECURITY.md`.
