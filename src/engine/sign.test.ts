import forge from "node-forge";
import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { makePdf } from "./samples";
import { readCertificate, signatureInfo, signPdf } from "./sign";
import { fonts, pdfjsText } from "./testkit";

const samplePdf = () => makePdf([{ content: "BT /Helv 24 Tf 72 720 Td (Test) Tj ET\n" }]);

/** A throwaway self-signed certificate in a password-protected .p12, like a file from a trust provider. */
function makeP12(password: string, name: string, notBefore: Date, notAfter: Date): Uint8Array {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01a2b3";
  cert.validity.notBefore = notBefore;
  cert.validity.notAfter = notAfter;
  const attrs = [{ name: "commonName", value: name, valueTagClass: forge.asn1.Type.UTF8 as never }, { name: "countryName", value: "RO" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: "3des" });
  return Uint8Array.from(forge.asn1.toDer(p12).getBytes(), (c) => c.charCodeAt(0));
}

const year = 365 * 24 * 3600 * 1000;
const now = new Date();
const p12 = makeP12("secret", "Test Semnătar Ș", new Date(now.getTime() - year), new Date(now.getTime() + year));
const bin = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");

describe("certificate signing", () => {
  it("reads the certificate and rejects a wrong password", () => {
    const c = readCertificate(p12, "secret");
    expect(c.name).toBe("Test Semnătar Ș");
    expect(() => readCertificate(p12, "wrong")).toThrow("error.certPassword");
  });

  it("rejects an expired certificate", () => {
    expect(() => readCertificate(p12, "secret", new Date(now.getTime() + 2 * year))).toThrow("error.certExpired");
  });

  it("writes a PAdES signature whose ByteRange covers the whole file and whose digest matches", async () => {
    const c = readCertificate(p12, "secret");
    const signed = await signPdf(await samplePdf(), c, { visible: { page: 0, rect: [300, 100, 520, 160] }, reason: "Test" });
    const text = bin(signed);
    expect(text).toContain("/SubFilter /ETSI.CAdES.detached");
    expect(text).toMatch(/\/FT \/Sig/);

    const [sig] = signatureInfo(signed);
    const [a, b, cOff, d] = sig.byteRange;
    expect(a).toBe(0);
    expect(cOff + d).toBe(signed.length); // nothing after the signed range
    expect(text[b]).toBe("<");
    expect(text[cOff - 1]).toBe(">");

    // the CMS digest is over exactly the two byte ranges
    const covered = text.slice(a, a + b) + text.slice(cOff, cOff + d);
    const msg = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.hexToBytes(sig.contents), { parseAllBytes: false } as never));
    const raw = (msg as unknown as { rawCapture: { authenticatedAttributes: forge.asn1.Asn1[]; signature: string } }).rawCapture;
    const mdAttr = raw.authenticatedAttributes.find((x) => forge.asn1.derToOid((x.value as forge.asn1.Asn1[])[0].value as string) === "1.2.840.113549.1.9.4")!;
    const digest = (((mdAttr.value as forge.asn1.Asn1[])[1].value as forge.asn1.Asn1[])[0].value) as string;
    expect(forge.util.bytesToHex(digest)).toBe(forge.md.sha256.create().update(covered).digest().toHex());

    // and the RSA signature over the signed attributes verifies with the certificate's key
    const attrsDer = forge.asn1.toDer(forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, raw.authenticatedAttributes)).getBytes();
    const pub = c.cert.publicKey as forge.pki.rsa.PublicKey;
    expect(pub.verify(forge.md.sha256.create().update(attrsDer).digest().getBytes(), raw.signature)).toBe(true);

    // still a valid PDF, with one page, for our engine and for PDF.js
    expect((await Engine.open(signed, fonts)).pages()).toHaveLength(1);
    expect((await pdfjsText(signed))[0]).toContain("Test");
  }, 30_000);
});
