declare module "pako" {
  export function deflate(data: Uint8Array, options?: unknown): Uint8Array;
  export function inflate(data: Uint8Array, options?: unknown): Uint8Array;
  const pako: { deflate: typeof deflate; inflate: typeof inflate };
  export default pako;
}

declare module "pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs" {
  export class JpegImage {
    constructor(options?: { decodeTransform?: unknown; colorTransform?: number });
    width: number;
    height: number;
    numComponents: number;
    parse(data: Uint8Array): void;
    getData(options: { width: number; height: number; forceRGB?: boolean; forceRGBA?: boolean; isSourcePDF?: boolean }): Uint8Array | Uint8ClampedArray;
  }
}

declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
