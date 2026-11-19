import { HmacFirmwareUrlSigner } from "./hmac-firmware-url-signer";

const NOW = new Date("2026-01-01T10:00:00.000Z");
const EXPIRES = new Date("2026-01-01T11:00:00.000Z");

function parse(url: string) {
  const parsed = new URL(url);
  return { parsed, exp: Number(parsed.searchParams.get("exp")), sig: parsed.searchParams.get("sig")! };
}

describe("HmacFirmwareUrlSigner", () => {
  const signer = new HmacFirmwareUrlSigner("s3cret", "http://192.168.1.10:3000");

  it("builds an absolute URL on the public base with exp in unix seconds and a hex sig", () => {
    const { parsed, exp, sig } = parse(signer.sign("rel-1", EXPIRES));

    expect(parsed.origin).toBe("http://192.168.1.10:3000");
    expect(parsed.pathname).toBe("/firmware/releases/rel-1/binary");
    expect(exp).toBe(EXPIRES.getTime() / 1000);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
  });

  it("verifies its own signature before expiry", () => {
    const { exp, sig } = parse(signer.sign("rel-1", EXPIRES));

    expect(signer.verify("rel-1", exp, sig, NOW)).toBe("ok");
  });

  it("rejects the signature once expired", () => {
    const { exp, sig } = parse(signer.sign("rel-1", EXPIRES));

    expect(signer.verify("rel-1", exp, sig, EXPIRES)).toBe("expired");
  });

  it("rejects a link reused for another release", () => {
    const { exp, sig } = parse(signer.sign("rel-1", EXPIRES));

    expect(signer.verify("rel-2", exp, sig, NOW)).toBe("invalid_signature");
  });

  it("rejects a tampered exp", () => {
    const { exp, sig } = parse(signer.sign("rel-1", EXPIRES));

    expect(signer.verify("rel-1", exp + 3600, sig, NOW)).toBe("invalid_signature");
  });

  it("rejects a signature made with another secret", () => {
    const { exp, sig } = parse(new HmacFirmwareUrlSigner("other", "http://x").sign("rel-1", EXPIRES));

    expect(signer.verify("rel-1", exp, sig, NOW)).toBe("invalid_signature");
  });

  it("rejects a malformed signature without throwing", () => {
    expect(signer.verify("rel-1", 1, "zz", NOW)).toBe("invalid_signature");
  });
});
