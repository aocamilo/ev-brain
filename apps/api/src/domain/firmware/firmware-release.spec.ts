import {
  detectEspChip,
  ESP_IMAGE_MAGIC,
  MAX_FIRMWARE_BYTES,
  isFirmwareTarget,
  isReportableOtaState,
  isValidFirmwareVersion,
  normalizeProgressPct,
  shouldApplyOtaReport,
  validateFirmwareImage,
} from "./firmware-release";

function image(size: number, firstByte = ESP_IMAGE_MAGIC): Uint8Array {
  const bytes = new Uint8Array(size);
  if (size > 0) bytes[0] = firstByte;
  return bytes;
}

describe("validateFirmwareImage", () => {
  it("accepts an image that starts with the ESP32 magic byte", () => {
    expect(validateFirmwareImage(image(1024))).toBeNull();
  });

  it("accepts an image of exactly the maximum size", () => {
    expect(validateFirmwareImage(image(MAX_FIRMWARE_BYTES))).toBeNull();
  });

  it("rejects an empty image", () => {
    expect(validateFirmwareImage(image(0))).toBe("empty_image");
  });

  it("rejects an image larger than 4 MB", () => {
    expect(validateFirmwareImage(image(MAX_FIRMWARE_BYTES + 1))).toBe("image_too_large");
  });

  it("rejects an image without the ESP32 magic byte", () => {
    expect(validateFirmwareImage(image(1024, 0x7f))).toBe("not_esp32_image");
  });
});

describe("isValidFirmwareVersion", () => {
  it.each(["2.0.1", "2.1.0-rc1", "10.0.0+build.5"])("accepts %s", (version) => {
    expect(isValidFirmwareVersion(version)).toBe(true);
  });

  it.each(["", "../etc/passwd", "2.0 beta", "a".repeat(40)])("rejects %p", (version) => {
    expect(isValidFirmwareVersion(version)).toBe(false);
  });
});

describe("isFirmwareTarget", () => {
  it("accepts central and charger only", () => {
    expect(isFirmwareTarget("central")).toBe(true);
    expect(isFirmwareTarget("charger")).toBe(true);
    expect(isFirmwareTarget("substation")).toBe(false);
  });
});

describe("isReportableOtaState", () => {
  it("does not let the central report 'pending'", () => {
    expect(isReportableOtaState("pending")).toBe(false);
    expect(isReportableOtaState("downloading")).toBe(true);
  });
});

describe("shouldApplyOtaReport", () => {
  it("applies progress while still in flight", () => {
    expect(shouldApplyOtaReport("pending", "downloading")).toBe(true);
    expect(shouldApplyOtaReport("downloading", "downloading")).toBe(true);
  });

  it("never revives a finished deployment with a stale downloading report", () => {
    expect(shouldApplyOtaReport("success", "downloading")).toBe(false);
    expect(shouldApplyOtaReport("failed", "downloading")).toBe(false);
  });

  it("applies a terminal state over another terminal state", () => {
    expect(shouldApplyOtaReport("rejected_busy", "success")).toBe(true);
  });
});

describe("normalizeProgressPct", () => {
  it("forces 100 on success", () => {
    expect(normalizeProgressPct("success", 40)).toBe(100);
  });

  it("clamps out-of-range and non-numeric values", () => {
    expect(normalizeProgressPct("downloading", 140)).toBe(100);
    expect(normalizeProgressPct("downloading", -3)).toBe(0);
    expect(normalizeProgressPct("downloading", "40")).toBe(0);
  });
});

describe("detectEspChip", () => {
  function image(chipId: number): Uint8Array {
    const b = new Uint8Array(64);
    b[0] = 0xe9;
    b[12] = chipId & 0xff; // esp_image_header_t.chip_id (u16 LE)
    b[13] = chipId >> 8;
    return b;
  }

  it("reads the chip from the ESP image header", () => {
    expect(detectEspChip(image(0))).toBe("esp32");
    expect(detectEspChip(image(9))).toBe("esp32s3");
    expect(detectEspChip(image(5))).toBe("esp32c3");
  });

  it("returns 'desconocido' for an unknown id or a truncated header", () => {
    expect(detectEspChip(image(0x7777))).toBe("desconocido");
    expect(detectEspChip(new Uint8Array([0xe9, 0x05]))).toBe("desconocido");
  });
});
