/**
 * Feeds the recent-documents shelf from the editor's events: an opened PDF is kept (with a cover thumbnail), a
 * saved one replaces the kept copy, so reopening continues from the last save.
 */
import { onEditor } from "../events";
import { pdf } from "../pdf";
import { get } from "../store";
import { list, put } from "./shelf";

let current: string | null = null;
/** the next "opened" event is a document reopened from the shelf: keep its entry instead of adding a new one */
let reopening: string | null = null;

export function setCurrent(id: string) { reopening = id; }

async function thumbnail(): Promise<string> {
  try {
    const info = get().pages[0];
    if (!info) return "";
    const scale = 180 / info.width;
    const r = await pdf.render(0, scale);
    const c = document.createElement("canvas");
    c.width = r.width; c.height = r.height;
    c.getContext("2d")!.putImageData(new ImageData(r.pixels as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
    return c.toDataURL("image/jpeg", 0.72);
  } catch {
    return "";
  }
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function keepRecent() {
  onEditor(async (e) => {
    if (e.type === "opened") {
      // the same file opened again (same name) keeps one place on the shelf
      const same = reopening ? null : (await list().catch(() => [])).find((x) => x.name === e.name);
      current = reopening ?? same?.id ?? newId();
      reopening = null;
      const id = current;
      put({ id, name: e.name, size: e.bytes.length, pages: get().pages.length, thumb: await thumbnail(), at: Date.now() }, e.bytes).catch(() => {});
    } else if (e.type === "saved" && current) {
      const id = current;
      put({ id, name: e.name, size: e.bytes.length, pages: get().pages.length, thumb: await thumbnail(), at: Date.now() }, e.bytes).catch(() => {});
    }
  });
}
