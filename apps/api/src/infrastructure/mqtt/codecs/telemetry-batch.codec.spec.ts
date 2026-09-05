import { decodeTelemetryBatch, TelemetryBatchDecodeError } from "./telemetry-batch.codec";

function buildBatch(readings: Array<[number, number, number]>): Buffer {
  const buf = Buffer.alloc(2 + readings.length * 6);
  buf.writeUInt16LE(readings.length, 0);
  readings.forEach(([chargerId, currentMa, energyWhDelta], i) => {
    const offset = 2 + i * 6;
    buf.writeUInt16LE(chargerId, offset);
    buf.writeUInt16LE(currentMa, offset + 2);
    buf.writeUInt16LE(energyWhDelta, offset + 4);
  });
  return buf;
}

describe("decodeTelemetryBatch", () => {
  it("decodes a single reading", () => {
    const buf = buildBatch([[2, 16_000, 22]]);

    const readings = decodeTelemetryBatch(buf);

    expect(readings).toEqual([{ chargerId: 2, currentMa: 16_000, energyWhDelta: 22 }]);
  });

  it("decodes three readings in order", () => {
    const buf = buildBatch([
      [2, 16_000, 22],
      [3, 8_000, 10],
      [4, 32_000, 40],
    ]);

    const readings = decodeTelemetryBatch(buf);

    expect(readings).toEqual([
      { chargerId: 2, currentMa: 16_000, energyWhDelta: 22 },
      { chargerId: 3, currentMa: 8_000, energyWhDelta: 10 },
      { chargerId: 4, currentMa: 32_000, energyWhDelta: 40 },
    ]);
  });

  it("decodes 60 readings from an exact 362-byte buffer, matching struct.pack_into in the firmware", () => {
    const readings: Array<[number, number, number]> = Array.from({ length: 60 }, (_, i) => [
      i + 2,
      16_000,
      20,
    ]);
    const buf = buildBatch(readings);

    expect(buf.length).toBe(362);
    expect(decodeTelemetryBatch(buf)).toHaveLength(60);
  });

  it("decodes an empty batch (count = 0) as an empty array", () => {
    const buf = buildBatch([]);

    expect(decodeTelemetryBatch(buf)).toEqual([]);
  });

  it("decodes values at the u16 boundary", () => {
    const buf = buildBatch([[65_535, 65_535, 65_535]]);

    expect(decodeTelemetryBatch(buf)).toEqual([{ chargerId: 65_535, currentMa: 65_535, energyWhDelta: 65_535 }]);
  });

  it("throws a decode error when the buffer is shorter than count implies", () => {
    const buf = buildBatch([[2, 16_000, 22]]).subarray(0, 5); // le falta 1 byte

    expect(() => decodeTelemetryBatch(buf)).toThrow(TelemetryBatchDecodeError);
  });

  it("throws a decode error when the buffer is too short to even hold the count header", () => {
    expect(() => decodeTelemetryBatch(Buffer.alloc(1))).toThrow(TelemetryBatchDecodeError);
  });
});
