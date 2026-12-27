import { describe, expect, it } from "vitest";
import { Engine, jpegOrientation } from "./engine";
import { jpg, makePdf, near, png, px } from "./samples";
import { fonts } from "./testkit";

/** Un PDF de probă: un rând de text, o linie albastră și un dreptunghi plin; opțional rotit. */
function sample(rotate: 0 | 90 = 0): Promise<Uint8Array> {
  return makePdf([{
    rotate,
    content:
      "BT /Helv 24 Tf 72 720 Td (Salut Foaie) Tj ET\n" +
      "BT /Helv 12 Tf 72 690 Td (Al doilea rand ramane) Tj ET\n" +
      "0 0 1 RG 4 w 72 600 m 300 600 l S\n" +
      "1 0 0 rg 320 500 100 60 re f\n",
  }]);
}

const open = async (b: Uint8Array | Promise<Uint8Array>) => Engine.open(await b, fonts);
const reopen = async (e: Engine) => Engine.open(await e.save(), fonts);

describe("Engine", () => {
  it("găsește rândurile, linia și dreptunghiul", async () => {
    const e = await open(sample());
    const c = e.components(0);
    expect(c.filter((x) => x.kind === "text").map((x) => x.text)).toEqual(["Salut Foaie", "Al doilea rand ramane"]);
    expect(c.filter((x) => x.kind === "path")).toHaveLength(2);
  });

  it("elimină un rând din fișier, nu doar îl acoperă", async () => {
    const e = await open(sample());
    const line = e.components(0).find((x) => x.text === "Salut Foaie")!;
    e.eraseComponent(0, line);
    const again = await reopen(e);
    expect(again.text(0)).not.toContain("Salut");
    expect(again.text(0)).toContain("Al doilea rand ramane");
  });

  it("radiera șterge doar ce atinge", async () => {
    const e = await open(sample());
    const first = e.components(0).find((x) => x.text === "Salut Foaie")!;
    // peste primele litere
    e.erase(0, [{ x: first.box.x, y: first.box.y, w: 20, h: first.box.h }], { text: true, images: true, paths: true });
    const t = e.text(0);
    expect(t).not.toContain("Salut");
    expect(t).toContain("Foaie");
    expect(t).toContain("Al doilea");
  });

  it("scrie desenul și textul cu diacritice în pagină, și pe o pagină rotită", async () => {
    for (const rot of [0, 90] as const) {
      const e = await open(sample(rot));
      await e.bake([
        { id: "1", page: 0, kind: "text", at: { x: 50, y: 50 }, text: "Știință și țară\nrândul doi", size: 14, color: "#1a1a1a", bold: false },
        { id: "2", page: 0, kind: "ink", points: [{ x: 10, y: 10 }, { x: 80, y: 40 }], color: "#ff0000", width: 3, opacity: 1 },
        { id: "3", page: 0, kind: "marker", points: [{ x: 10, y: 60 }, { x: 200, y: 60 }], color: "#ffe066", width: 14 },
        { id: "4", page: 0, kind: "whiteout", box: { x: 0, y: 0, w: 20, h: 20 }, color: "#ffffff" },
        { id: "5", page: 0, kind: "arrow", from: { x: 100, y: 100 }, to: { x: 200, y: 150 }, color: "#000000", width: 2 },
      ]);
      const again = await reopen(e);
      const t = again.text(0);
      expect(t).toContain("Știință și țară");
      expect(t).toContain("rândul doi");
      expect(t).toContain("Salut Foaie");
      // textul adăugat stă unde l-a pus omul, în spațiul paginii (și pe pagina rotită)
      const added = again.components(0).find((x) => x.text?.startsWith("Știință"))!;
      expect(Math.abs(added.box.x - 50)).toBeLessThan(3);
      expect(added.box.y).toBeGreaterThan(48);
      expect(added.box.y).toBeLessThan(70);
    }
  });

  it("paginile: adaugă, mută, rotește, unește, șterge", async () => {
    const e = await open(sample());
    e.insertBlank(0, 300, 400);
    expect(e.pages()).toEqual([{ width: 300, height: 400 }, { width: 595, height: 842 }]);
    e.movePage(0, 1);
    expect(e.pages()[1]).toEqual({ width: 300, height: 400 });
    e.rotatePage(1, 90);
    expect(e.pages()[1]).toEqual({ width: 400, height: 300 });
    expect(await e.merge(await sample())).toBe(1);
    expect(e.pages()).toHaveLength(3);
    e.deletePage(0);
    expect(e.pages()).toHaveLength(2);
    await expect(open(new TextEncoder().encode("nu e pdf"))).rejects.toThrow("error.notPdf");
    const one = await open(sample());
    expect(() => one.deletePage(0)).toThrow("error.lastPage");
  });

  it("randează pixeli RGBA", async () => {
    const e = await open(sample());
    const r = await e.render(0, 0.5);
    expect(r.pixels.length).toBe(r.width * r.height * 4);
    expect(r.width).toBe(Math.ceil(595 * 0.5));
    // the red rectangle is drawn where it is: x 320..420, y (from the top) 842-560..842-500
    expect(near(px(r, 185, 160), [255, 0, 0])).toBe(true);
  });

  it("extracts chosen pages into a new PDF, in order, keeping rotation", async () => {
    const e = await open(sample());
    await e.merge(await sample(90));
    e.insertBlank(2, 200, 300);
    const out = await open(e.extract([2, 1]));
    expect(out.pages()).toEqual([{ width: 200, height: 300 }, { width: 842, height: 595 }]);
    expect(out.text(1)).toContain("Salut Foaie");
    expect(e.pages()).toHaveLength(3); // the source is untouched
    await expect(e.extract([])).rejects.toThrow("error.noPages");
    await expect(e.extract([7])).rejects.toThrow("error.noPages");
  });

  it("turns PNG and JPEG images into pages, never upscaled, at most A4", async () => {
    const out = await open(Engine.fromImages([png(300, 200), jpg(2400, 1200, 80)]));
    expect(out.pages()).toEqual([{ width: 300, height: 200 }, { width: 842, height: 421 }]);
    // the picture fills the page: left half red, right half blue
    const r = await out.render(0, 1);
    expect(px(r, 30, 100)).toEqual([255, 0, 0]);
    expect(px(r, 270, 100)).toEqual([0, 0, 255]);
    await expect(Engine.fromImages([new TextEncoder().encode("nope")])).rejects.toThrow("error.badImage");
  });

  it("applies the EXIF orientation of phone photos", async () => {
    const jpeg = withOrientation(jpg(400, 200, 95), 6);
    expect(jpegOrientation(jpeg)).toBe(6);
    expect(jpegOrientation(png(10, 10))).toBe(1);
    const out = await open(Engine.fromImages([jpeg]));
    // stored 400×200 and turned 90° clockwise: shown 200×400, the stored left (red) half on top
    expect(out.pages()).toEqual([{ width: 200, height: 400 }]);
    const r = await out.render(0, 1);
    expect(near(px(r, 100, 40), [255, 0, 0])).toBe(true);
    expect(near(px(r, 100, 360), [0, 0, 255])).toBe(true);
  });
});

/** Inserts a minimal EXIF block (big-endian, one Orientation entry) right after the JPEG start marker. */
function withOrientation(jpeg: Uint8Array, o: number): Uint8Array {
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  return new Uint8Array([...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)]);
}
