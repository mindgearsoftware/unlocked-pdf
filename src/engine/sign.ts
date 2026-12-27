/**
 * Digital signatures with a certificate file (.p12 / .pfx), entirely on the device.
 *
 * The signature is PAdES baseline B-B (SubFilter ETSI.CAdES.detached): a detached CMS SignedData over the file's
 * ByteRange, with the signing-certificate-v2 attribute that PAdES requires. MuPDF's JS build has no signing API,
 * so pdf-lib adds the signature field and placeholder, and node-forge reads the certificate and does the RSA math.
 * Errors carry an i18n key as their message (like the engine's other errors).
 */
import forge from "node-forge";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from "pdf-lib";

export type Certificate = {
  key: forge.pki.rsa.PrivateKey;
  cert: forge.pki.Certificate;
  chain: forge.pki.Certificate[];
  /** the signer's name (subject CN), shown to the user and in the stamp */
  name: string;
  issuer: string;
  notBefore: Date;
  notAfter: Date;
};

export type SignOptions = {
  /** a visible signature: page index and rectangle in PDF user space [x1, y1, x2, y2]; omitted = invisible */
  visible?: { page: number; rect: [number, number, number, number] };
  reason?: string;
  location?: string;
  date?: Date;
};

/** Room reserved for the CMS blob: enough for a certificate chain of a few RSA-4096 certificates. */
const SIG_BYTES = 16384;
const BYTE_RANGE_PLACEHOLDER = "**********";

const bin = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};
const fromBin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** forge keeps UTF8String values as raw UTF-8 bytes; names with diacritics need decoding. */
function text(v: unknown): string {
  const s = String(v ?? "?");
  try { return forge.util.decodeUtf8(s); } catch { return s; }
}
const cn = (attrs: forge.pki.CertificateField[]) =>
  text(attrs.find((a) => a.shortName === "CN")?.value ?? attrs.find((a) => a.shortName === "O")?.value);

/** Reads a PKCS#12 file. Throws "error.certPassword", "error.certNoKey", "error.certExpired", "error.certNotYet". */
export function readCertificate(p12: Uint8Array, password: string, now = new Date()): Certificate {
  let parsed: forge.pkcs12.Pkcs12Pfx;
  try {
    parsed = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin(p12)), false, password);
  } catch {
    // a wrong password and a damaged file look the same to the MAC check
    throw new Error("error.certPassword");
  }
  const keyBags = [
    ...(parsed.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(parsed.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const key = keyBags.find((b) => b.key && "n" in b.key)?.key as forge.pki.rsa.PrivateKey | undefined;
  if (!key) throw new Error("error.certNoKey");
  const certs = (parsed.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [])
    .map((b) => b.cert).filter((c): c is forge.pki.Certificate => Boolean(c));
  // the signer's certificate is the one whose public key matches the private key; the rest is the chain
  const own = certs.find((c) => {
    const pub = c.publicKey as forge.pki.rsa.PublicKey;
    return pub.n && pub.n.equals(key.n) && pub.e.equals(key.e);
  });
  if (!own) throw new Error("error.certNoKey");
  if (now > own.validity.notAfter) throw new Error("error.certExpired");
  if (now < own.validity.notBefore) throw new Error("error.certNotYet");
  return {
    key, cert: own, chain: certs.filter((c) => c !== own),
    name: cn(own.subject.attributes), issuer: cn(own.issuer.attributes),
    notBefore: own.validity.notBefore, notAfter: own.validity.notAfter,
  };
}

/** Adds an empty signature field (fixed-size placeholders) so the bytes around it can be hashed and filled in. */
async function withPlaceholder(pdf: Uint8Array, c: Certificate, o: SignOptions, date: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const ctx = doc.context;
  const pages = doc.getPages();
  const page = pages[o.visible ? Math.min(o.visible.page, pages.length - 1) : 0];

  const byteRange = PDFArray.withContext(ctx);
  byteRange.push(PDFNumber.of(0));
  for (let i = 0; i < 3; i++) byteRange.push(PDFName.of(BYTE_RANGE_PLACEHOLDER));
  const sig: Record<string, unknown> = {
    Type: "Sig",
    Filter: "Adobe.PPKLite",
    SubFilter: "ETSI.CAdES.detached",
    ByteRange: byteRange,
    Contents: PDFHexString.of("0".repeat(SIG_BYTES * 2)),
    M: PDFString.fromDate(date),
    Name: PDFHexString.fromText(c.name),
  };
  if (o.reason) sig.Reason = PDFHexString.fromText(o.reason);
  if (o.location) sig.Location = PDFHexString.fromText(o.location);
  const sigRef = ctx.register(ctx.obj(sig as never));

  const widget = ctx.obj({
    Type: "Annot",
    Subtype: "Widget",
    FT: "Sig",
    Rect: o.visible ? o.visible.rect : [0, 0, 0, 0],
    V: sigRef,
    T: PDFHexString.fromText(`Signature ${Date.now()}`),
    F: 4,
    P: page.ref,
  });
  const widgetRef = ctx.register(widget);
  const annots = page.node.lookup(PDFName.of("Annots"));
  if (annots instanceof PDFArray) annots.push(widgetRef);
  else page.node.set(PDFName.of("Annots"), ctx.obj([widgetRef]));

  let form = doc.catalog.lookup(PDFName.of("AcroForm"));
  if (!(form instanceof PDFDict)) {
    form = ctx.obj({ Fields: [] });
    doc.catalog.set(PDFName.of("AcroForm"), form as PDFDict);
  }
  const f = form as PDFDict;
  const fields = f.lookup(PDFName.of("Fields"));
  if (fields instanceof PDFArray) fields.push(widgetRef);
  else f.set(PDFName.of("Fields"), ctx.obj([widgetRef]));
  // 1 = the document has signatures, 2 = append only (viewers warn on later rewrites)
  f.set(PDFName.of("SigFlags"), PDFNumber.of(3));
  return doc.save({ useObjectStreams: false });
}

const { asn1 } = forge;
const seq = (v: forge.asn1.Asn1[]) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, v);
const set = (v: forge.asn1.Asn1[]) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, v);
const oid = (o: string) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(o).getBytes());
const octets = (s: string) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, s);
const int = (n: number) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, asn1.integerToDer(n).getBytes());
const nul = () => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, "");
const algo = (o: string, params = true) => seq(params ? [oid(o), nul()] : [oid(o)]);
const der = (a: forge.asn1.Asn1) => asn1.toDer(a).getBytes();

const OID = {
  data: "1.2.840.113549.1.7.1",
  signedData: "1.2.840.113549.1.7.2",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingCertificateV2: "1.2.840.113549.1.9.16.2.47",
  sha256: "2.16.840.1.101.3.4.2.1",
  rsa: "1.2.840.113549.1.1.1",
};

/** A detached CMS SignedData (CAdES-BES) over `content`. */
function cms(content: string, c: Certificate): string {
  const attr = (type: string, value: forge.asn1.Asn1) => seq([oid(type), set([value])]);
  const certDer = der(forge.pki.certificateToAsn1(c.cert));
  const attrs = [
    attr(OID.contentType, oid(OID.data)),
    attr(OID.messageDigest, octets(forge.md.sha256.create().update(content).digest().getBytes())),
    // ESSCertIDv2 with the default hash (SHA-256): binds the signature to this exact certificate
    attr(OID.signingCertificateV2, seq([seq([seq([octets(forge.md.sha256.create().update(certDer).digest().getBytes())])])])),
  ].sort((a, b) => (der(a) < der(b) ? -1 : 1)); // DER: SET OF sorted by encoding

  // what is signed is the attributes encoded as a SET (RFC 5652 §5.4), not the [0] IMPLICIT form stored below
  const md = forge.md.sha256.create().update(der(set(attrs)));
  const signature = c.key.sign(md);

  // issuer and serial copied byte for byte from the certificate: re-encoding the name can change string types,
  // and verifiers then fail to match the signer to its certificate
  const tbs = (asn1.fromDer(certDer).value as forge.asn1.Asn1[])[0].value as forge.asn1.Asn1[];
  const off = tbs[0].tagClass === asn1.Class.CONTEXT_SPECIFIC ? 1 : 0;
  const signerInfo = seq([
    int(1),
    seq([tbs[off + 2], tbs[off]]),
    algo(OID.sha256, false),
    asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, attrs),
    algo(OID.rsa),
    octets(signature),
  ]);
  const signedData = seq([
    int(1),
    set([algo(OID.sha256, false)]),
    seq([oid(OID.data)]),
    asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [c.cert, ...c.chain].map((x) => forge.pki.certificateToAsn1(x))),
    set([signerInfo]),
  ]);
  return der(seq([oid(OID.signedData), asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [signedData])]));
}

/** Signs a finished PDF. Anything changed in the file afterwards breaks the signature, so this is the last step. */
export async function signPdf(pdf: Uint8Array, c: Certificate, o: SignOptions = {}): Promise<Uint8Array> {
  const date = o.date ?? new Date();
  const bytes = await withPlaceholder(pdf, c, o, date);
  let text = bin(bytes);

  const hole = "<" + "0".repeat(SIG_BYTES * 2) + ">";
  const start = text.lastIndexOf(hole);
  if (start < 0) throw new Error("error.signFailed");
  const end = start + hole.length;
  const range = [0, start, end, text.length - end];

  const placeholder = `[ 0 /${BYTE_RANGE_PLACEHOLDER} /${BYTE_RANGE_PLACEHOLDER} /${BYTE_RANGE_PLACEHOLDER} ]`;
  const at = text.lastIndexOf(placeholder);
  if (at < 0) throw new Error("error.signFailed");
  // same length as the placeholder, so no offset in the file moves
  const actual = `[${range.join(" ")}]`.padEnd(placeholder.length, " ");
  text = text.slice(0, at) + actual + text.slice(at + placeholder.length);

  const blob = forge.util.bytesToHex(cms(text.slice(0, start) + text.slice(end), c));
  if (blob.length > SIG_BYTES * 2) throw new Error("error.signFailed");
  text = text.slice(0, start + 1) + blob.padEnd(SIG_BYTES * 2, "0") + text.slice(end - 1);
  return fromBin(text);
}

/** What a signed file says about its signature(s): used by the test and to confirm the result to the user. */
export function signatureInfo(pdf: Uint8Array): { byteRange: number[]; contents: string }[] {
  const text = bin(pdf);
  const out: { byteRange: number[]; contents: string }[] = [];
  const re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const br = m.slice(1, 5).map(Number);
    out.push({ byteRange: br, contents: text.slice(br[1] + 1, br[2] - 1) });
  }
  return out;
}
