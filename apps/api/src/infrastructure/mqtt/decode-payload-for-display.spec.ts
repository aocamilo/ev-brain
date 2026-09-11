import { decodePayloadForDisplay } from "./decode-payload-for-display";

describe("decodePayloadForDisplay", () => {
  it("returns JSON text as-is for a normal JSON topic", () => {
    const payload = Buffer.from('{"state":"online"}');

    const result = decodePayloadForDisplay("sites/test-site/central/status", payload);

    expect(result).toBe('{"state":"online"}');
  });

  it("returns the raw text when the payload isn't valid JSON but the topic isn't telemetry", () => {
    const payload = Buffer.from("not json");

    const result = decodePayloadForDisplay("sites/test-site/central/alarms", payload);

    expect(result).toBe("not json");
  });

  it("shows a placeholder for an empty payload", () => {
    const result = decodePayloadForDisplay("sites/test-site/central/status", Buffer.alloc(0));

    expect(result).toBe("<vacío>");
  });

  it("decodes a telemetry/batch binary payload into readable JSON", () => {
    // count(u16)=1, charger_id(u16)=2, current_ma(u16)=16000, energy_wh_delta(u16)=5
    const payload = Buffer.alloc(2 + 6);
    payload.writeUInt16LE(1, 0);
    payload.writeUInt16LE(2, 2);
    payload.writeUInt16LE(16_000, 4);
    payload.writeUInt16LE(5, 6);

    const result = decodePayloadForDisplay("sites/test-site/central/telemetry/batch", payload);

    expect(JSON.parse(result)).toEqual([{ chargerId: 2, currentMa: 16_000, energyWhDelta: 5 }]);
  });

  it("shows a placeholder for an unreadable telemetry/batch payload instead of throwing", () => {
    const payload = Buffer.from([0xff]);

    const result = decodePayloadForDisplay("sites/test-site/central/telemetry/batch", payload);

    expect(result).toContain("ilegible");
  });
});
