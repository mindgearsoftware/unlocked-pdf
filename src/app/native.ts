/** The app's own native plugin (android/.../FilesPlugin.java): files from "Open with"/share, saving to Downloads. */
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export type Incoming = { path: string; name: string };

interface FilesPlugin {
  takeIncoming(): Promise<{ path?: string; name?: string }>;
  addListener(event: "incoming", fn: (f: Incoming) => void): Promise<PluginListenerHandle>;
  saveBegin(o: { name: string }): Promise<{ id: string }>;
  saveChunk(o: { id: string; data: string }): Promise<void>;
  saveEnd(o: { id: string }): Promise<{ where: string }>;
  info(): Promise<{ debug: boolean; sdk: number }>;
}

export const Files = registerPlugin<FilesPlugin>("Files");

/** The native side copies the shared file into the app cache; the WebView reads it back without base64. */
export async function readIncoming(f: Incoming): Promise<File> {
  const r = await fetch(Capacitor.convertFileSrc(`file://${f.path}`));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new File([await r.arrayBuffer()], f.name, { type: "application/pdf" });
}

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Chunks keep each bridge message small, so large PDFs don't hit WebView message limits. */
export async function saveToDownloads(bytes: Uint8Array, fileName: string): Promise<string> {
  const { id } = await Files.saveBegin({ name: fileName });
  const CHUNK = 1536 * 1024;
  for (let i = 0; i < bytes.length; i += CHUNK) await Files.saveChunk({ id, data: base64(bytes.subarray(i, i + CHUNK)) });
  return (await Files.saveEnd({ id })).where;
}
