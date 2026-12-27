/**
 * Opening encrypted PDFs that need no password to read (the common "owner password" kind, with print/copy limits):
 * the standard security handler, RC4 40–128 bit, AES-128 and AES-256 (revisions 2–6), as in ISO 32000-2 §7.6.
 * The document is decrypted while it is parsed and saved without encryption. A file that needs a password to be
 * read throws "error.password".
 */
import forge from "node-forge";
import {
  PDFArray, PDFContext, PDFDict, PDFHexString, PDFName, PDFNumber, PDFObject, PDFObjectParser, PDFObjectStreamParser,
  PDFParser, PDFRawStream, PDFRef, PDFString, PDFXRefStreamParser,
} from "pdf-lib";
import { hexOf } from "./cos";

const PAD = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

const bin = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const fromBin = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const md5 = (b: Uint8Array) => fromBin(forge.md.md5.create().update(bin(b)).digest().getBytes());

export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    const t = s[i]; s[i] = s[j]; s[j] = t;
  }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    const t = s[i]; s[i] = s[j]; s[j] = t;
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

const subtle = (): SubtleCrypto | null => (globalThis.crypto && globalThis.crypto.subtle) || null;

async function sha(bits: 256 | 384 | 512, data: Uint8Array): Promise<Uint8Array> {
  const s = subtle();
  if (s) return new Uint8Array(await s.digest(`SHA-${bits}`, data as BufferSource));
  const md = bits === 256 ? forge.md.sha256.create() : bits === 384 ? forge.md.sha384.create() : forge.md.sha512.create();
  return fromBin(md.update(bin(data)).digest().getBytes());
}

/** AES-CBC without padding (lengths are whole blocks). */
function aesNoPad(encrypt: boolean, key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const c = encrypt ? forge.cipher.createCipher("AES-CBC", bin(key)) : forge.cipher.createDecipher("AES-CBC", bin(key));
  c.start({ iv: bin(iv) });
  c.update(forge.util.createBuffer(bin(data)));
  (c.finish as (f?: () => boolean) => boolean)(() => true);
  return fromBin(c.output.getBytes()).subarray(0, data.length);
}

/** AES-CBC with the IV in the first 16 bytes and PKCS#5 padding (how PDF streams and strings are stored). */
async function aesDecrypt(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (data.length < 32 || data.length % 16) {
    // too short for IV + one block, or not whole blocks: decrypt what is whole, as viewers do
    const n = Math.max(0, data.length - 16 - ((data.length - 16) % 16));
    return n > 0 ? aesNoPad(false, key, data.subarray(0, 16), data.subarray(16, 16 + n)) : new Uint8Array(0);
  }
  const s = subtle();
  if (s) {
    try {
      const k = await s.importKey("raw", key as BufferSource, "AES-CBC", false, ["decrypt"]);
      return new Uint8Array(await s.decrypt({ name: "AES-CBC", iv: data.subarray(0, 16) as BufferSource }, k, data.subarray(16) as BufferSource));
    } catch { /* bad padding: below, without the check */ }
  }
  const out = aesNoPad(false, key, data.subarray(0, 16), data.subarray(16));
  const pad = out[out.length - 1];
  return pad >= 1 && pad <= 16 ? out.subarray(0, out.length - pad) : out;
}

type Method = "None" | "V2" | "AESV2" | "AESV3";

export class Decryptor {
  constructor(private key: Uint8Array, private stm: Method, private str: Method, private encryptMetadata: boolean, readonly encryptRef: PDFRef | undefined) {}

  private objKey(ref: PDFRef, aes: boolean): Uint8Array {
    const extra = Uint8Array.from([ref.objectNumber & 255, (ref.objectNumber >> 8) & 255, (ref.objectNumber >> 16) & 255, ref.generationNumber & 255, (ref.generationNumber >> 8) & 255]);
    const h = md5(cat(this.key, extra, aes ? Uint8Array.from([0x73, 0x41, 0x6c, 0x54]) : new Uint8Array(0)));
    return h.subarray(0, Math.min(this.key.length + 5, 16));
  }

  private async run(m: Method, ref: PDFRef, data: Uint8Array): Promise<Uint8Array> {
    if (m === "None") return data;
    if (m === "AESV3") return aesDecrypt(this.key, data);
    if (m === "AESV2") return aesDecrypt(this.objKey(ref, true), data);
    return rc4(this.objKey(ref, false), data);
  }

  /** Decrypts the strings and the stream data of one indirect object (returns the object to store). */
  async object(ref: PDFRef, o: PDFObject, ctx: PDFContext): Promise<PDFObject> {
    if (this.encryptRef && ref.objectNumber === this.encryptRef.objectNumber && ref.generationNumber === this.encryptRef.generationNumber) return o;
    if (o instanceof PDFRawStream) {
      const type = o.dict.lookup(PDFName.of("Type"));
      await this.strings(ref, o.dict);
      if (type === PDFName.of("XRef")) return o;
      if (type === PDFName.of("Metadata") && !this.encryptMetadata) return o;
      // a crypt filter named in the stream itself (/Crypt with /Identity): left as is
      const f = o.dict.lookup(PDFName.of("Filter"));
      if (f === PDFName.of("Crypt") || (f instanceof PDFArray && f.asArray().some((x) => x === PDFName.of("Crypt")))) return o;
      const data = await this.run(this.stm, ref, o.contents);
      o.dict.set(PDFName.of("Length"), PDFNumber.of(data.length));
      return PDFRawStream.of(o.dict, data);
    }
    return this.strings(ref, o, ctx);
  }

  private async strings(ref: PDFRef, o: PDFObject, ctx?: PDFContext): Promise<PDFObject> {
    if (o instanceof PDFString || o instanceof PDFHexString) return hexOf(await this.run(this.str, ref, o.asBytes()));
    if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) o.set(i, await this.strings(ref, o.get(i), ctx));
      return o;
    }
    if (o instanceof PDFDict) {
      const sig = o.has(PDFName.of("ByteRange"));
      for (const [k, v] of o.entries()) {
        // the signature value is stored in clear, so the signed bytes stay what was signed
        if (sig && k === PDFName.of("Contents")) continue;
        o.set(k, await this.strings(ref, v, ctx));
      }
      return o;
    }
    return o;
  }
}

/** The last trailer's /Encrypt reference and /ID, found in the raw file (they are needed before parsing objects). */
function findTrailerInfo(bytes: Uint8Array): { enc?: PDFRef; id?: Uint8Array } {
  // latin1 view of the tail is enough: the trailer (or the xref stream dictionary) is near the end
  const tail = bin(bytes.subarray(Math.max(0, bytes.length - 4 * 1024 * 1024)));
  let enc: PDFRef | undefined, id: Uint8Array | undefined;
  const re = /\/Encrypt\s+(\d+)\s+(\d+)\s+R/g;
  for (let m = re.exec(tail); m; m = re.exec(tail)) enc = PDFRef.of(Number(m[1]), Number(m[2]));
  const ri = /\/ID\s*\[\s*(<[0-9A-Fa-f\s]*>|\((?:\\.|[^\\)])*\))/g;
  for (let m = ri.exec(tail); m; m = ri.exec(tail)) {
    const s = m[1];
    if (s.startsWith("<")) {
      const hex = s.slice(1, -1).replace(/\s+/g, "");
      id = Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
    } else {
      id = PDFString.of(s.slice(1, -1)).asBytes();
    }
  }
  return { enc, id };
}

/** The encryption dictionary itself (parsed from its "n g obj" in the file). */
function readEncryptDict(bytes: Uint8Array, ref: PDFRef): PDFDict | undefined {
  const text = bin(bytes);
  const re = new RegExp(`(?:^|[^0-9])${ref.objectNumber}\\s+${ref.generationNumber}\\s+obj`, "g");
  let at = -1;
  for (let m = re.exec(text); m; m = re.exec(text)) at = m.index + m[0].indexOf(String(ref.objectNumber));
  if (at < 0) return undefined;
  const start = text.indexOf("obj", at) + 3;
  const ctx = PDFContext.create();
  try {
    const o = PDFObjectParser.forBytes(bytes.subarray(start), ctx).parseObject();
    return o instanceof PDFDict ? o : undefined;
  } catch {
    return undefined;
  }
}

const bytesOf = (d: PDFDict, key: string): Uint8Array => {
  const v = d.get(PDFName.of(key));
  return v instanceof PDFString || v instanceof PDFHexString ? v.asBytes() : new Uint8Array(0);
};
const numOf = (d: PDFDict, key: string, dflt: number) => {
  const v = d.get(PDFName.of(key));
  return v instanceof PDFNumber ? v.asNumber() : dflt;
};

async function hash2B(pw: Uint8Array, salt: Uint8Array, udata: Uint8Array): Promise<Uint8Array> {
  let k = await sha(256, cat(pw, salt, udata));
  for (let i = 0; ; i++) {
    const unit = cat(pw, k, udata);
    const k1 = new Uint8Array(unit.length * 64);
    for (let j = 0; j < 64; j++) k1.set(unit, j * unit.length);
    const e = aesNoPad(true, k.subarray(0, 16), k.subarray(16, 32), k1);
    let mod = 0;
    for (let j = 0; j < 16; j++) mod += e[j];
    mod %= 3;
    k = await sha(mod === 0 ? 256 : mod === 1 ? 384 : 512, e);
    if (i >= 63 && e[e.length - 1] <= i - 31) break;
  }
  return k.subarray(0, 32);
}

/** Works out the file key with the empty user password; throws "error.password" when that is not enough. */
async function fileKey(enc: PDFDict, id: Uint8Array): Promise<{ key: Uint8Array; stm: Method; str: Method; meta: boolean }> {
  const filter = enc.get(PDFName.of("Filter"));
  if (filter !== PDFName.of("Standard")) throw new Error("error.password");
  const V = numOf(enc, "V", 0), R = numOf(enc, "R", 2);
  const O = bytesOf(enc, "O"), U = bytesOf(enc, "U");
  const P = numOf(enc, "P", 0);
  const metaObj = enc.get(PDFName.of("EncryptMetadata"));
  const meta = !(metaObj && metaObj.toString() === "false");

  const method = (which: "StmF" | "StrF"): Method => {
    if (V < 4) return "V2";
    const cfName = enc.get(PDFName.of(which));
    if (!cfName || cfName === PDFName.of("Identity")) return "None";
    const cf = enc.lookupMaybe(PDFName.of("CF"), PDFDict)?.lookupMaybe(cfName as PDFName, PDFDict);
    const cfm = cf?.get(PDFName.of("CFM"));
    if (cfm === PDFName.of("AESV2")) return "AESV2";
    if (cfm === PDFName.of("AESV3")) return "AESV3";
    if (cfm === PDFName.of("None")) return "None";
    return "V2";
  };
  const stm = method("StmF"), str = method("StrF");

  if (R >= 5) {
    const pw = new Uint8Array(0);
    const vsalt = U.subarray(32, 40), ksalt = U.subarray(40, 48);
    const check = R === 5 ? await sha(256, cat(pw, vsalt)) : await hash2B(pw, vsalt, new Uint8Array(0));
    if (bin(check) !== bin(U.subarray(0, 32))) throw new Error("error.password");
    const inter = R === 5 ? await sha(256, cat(pw, ksalt)) : await hash2B(pw, ksalt, new Uint8Array(0));
    const key = aesNoPad(false, inter, new Uint8Array(16), bytesOf(enc, "UE").subarray(0, 32));
    return { key, stm, str, meta };
  }

  const n = R === 2 ? 5 : Math.max(5, Math.min(16, numOf(enc, "Length", 40) / 8));
  const keyFor = (userPw: Uint8Array) => {
    const padded = cat(userPw, PAD).subarray(0, 32);
    const p = Uint8Array.from([P & 255, (P >> 8) & 255, (P >> 16) & 255, (P >>> 24) & 255]);
    let h = md5(cat(padded, O.subarray(0, 32), p, id, R >= 4 && !meta ? Uint8Array.from([255, 255, 255, 255]) : new Uint8Array(0)));
    if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
    return h.subarray(0, n);
  };
  const userOk = (key: Uint8Array) => {
    if (R === 2) return bin(rc4(key, PAD)) === bin(U.subarray(0, 32));
    let x = rc4(key, md5(cat(PAD, id)));
    for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
    return bin(x.subarray(0, 16)) === bin(U.subarray(0, 16));
  };
  let key = keyFor(new Uint8Array(0));
  if (!userOk(key)) {
    // the empty owner password reveals the user password (Algorithm 7)
    let h = md5(PAD);
    if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h);
    const ok = h.subarray(0, n);
    let upw = O.subarray(0, 32);
    if (R === 2) upw = rc4(ok, upw);
    else for (let i = 19; i >= 0; i--) upw = rc4(ok.map((b) => b ^ i), upw);
    key = keyFor(upw);
    if (!userOk(key)) throw new Error("error.password");
  }
  return { key, stm, str, meta };
}

const ENDOBJ = [0x65, 0x6e, 0x64, 0x6f, 0x62, 0x6a];

type ParserInternals = {
  parseIndirectObjectHeader(): PDFRef; skipWhitespaceAndComments(): void; parseObject(): PDFObject;
  matchKeyword(k: number[]): boolean; context: PDFContext; shouldWaitForTick: () => boolean;
  parseIndirectObject(): Promise<PDFRef>;
};

/** pdf-lib's object reader, with each object decrypted as it is read (before object streams are unpacked). */
function decryptingReader(self: ParserInternals, dec: Decryptor) {
  return async (): Promise<PDFRef> => {
    const ref = self.parseIndirectObjectHeader();
    self.skipWhitespaceAndComments();
    let object = self.parseObject();
    self.skipWhitespaceAndComments();
    self.matchKeyword(ENDOBJ);
    object = await dec.object(ref, object, self.context);
    if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Type")) === PDFName.of("ObjStm")) {
      await PDFObjectStreamParser.forStream(object, self.shouldWaitForTick).parseIntoContext();
    } else if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Type")) === PDFName.of("XRef")) {
      PDFXRefStreamParser.forStream(object).parseIntoContext();
    } else {
      self.context.assign(ref, object);
    }
    return ref;
  };
}

/** Parses a PDF into a pdf-lib context, decrypting it if it is encrypted. The context has no /Encrypt left. */
export async function parsePdf(bytes: Uint8Array): Promise<PDFContext> {
  const { enc: encRef, id } = findTrailerInfo(bytes);
  const encDict = encRef ? readEncryptDict(bytes, encRef) : undefined;
  const parser = PDFParser.forBytesWithOptions(bytes, Infinity, false, false);
  if (encRef && encDict) {
    const k = await fileKey(encDict, id ?? new Uint8Array(0));
    const self = parser as unknown as ParserInternals;
    self.parseIndirectObject = decryptingReader(self, new Decryptor(k.key, k.stm, k.str, k.meta, encRef));
  }
  const ctx = await parser.parseDocument();
  if (ctx.trailerInfo.Encrypt) {
    const e = ctx.trailerInfo.Encrypt;
    if (e instanceof PDFRef) ctx.delete(e);
    ctx.trailerInfo.Encrypt = undefined;
  }
  return ctx;
}
