import { buildTopic, extractSiteId, matchTopic, topicPattern } from "./topics";

describe("buildTopic", () => {
  it("builds the auth/response topic for a given site", () => {
    expect(buildTopic("server_auth_response", "test-site")).toBe("sites/test-site/server/auth/response");
  });

  it("builds the telemetry batch topic for a given site", () => {
    expect(buildTopic("central_telemetry_batch", "test-site")).toBe("sites/test-site/central/telemetry/batch");
  });

  it("builds the OTA command topic for a given site", () => {
    expect(buildTopic("server_ota_command", "test-site")).toBe("sites/test-site/server/ota/command");
  });

  it("builds the OTA status, inventory and telemetry detail topics", () => {
    expect(buildTopic("central_ota_status", "s1")).toBe("sites/s1/central/ota/status");
    expect(buildTopic("central_inventory", "s1")).toBe("sites/s1/central/inventory");
    expect(buildTopic("central_telemetry_detail", "s1")).toBe("sites/s1/central/telemetry/detail");
  });
});

describe("topicPattern", () => {
  it("replaces the site id with a single-level wildcard", () => {
    expect(topicPattern("central_ota_status")).toBe("sites/+/central/ota/status");
  });

  it("produces patterns that match the built topics and nothing else", () => {
    expect(matchTopic(topicPattern("central_telemetry_detail"), buildTopic("central_telemetry_detail", "s1"))).toBe(true);
    expect(matchTopic(topicPattern("central_telemetry_detail"), buildTopic("central_telemetry_batch", "s1"))).toBe(false);
  });
});

describe("matchTopic", () => {
  it("matches an exact literal topic", () => {
    expect(matchTopic("sites/test-site/central/status", "sites/test-site/central/status")).toBe(true);
  });

  it("matches a + wildcard in the middle", () => {
    expect(matchTopic("sites/+/central/status", "sites/test-site/central/status")).toBe(true);
  });

  it("does not match when a literal segment differs", () => {
    expect(matchTopic("sites/+/central/status", "sites/test-site/central/config")).toBe(false);
  });

  it("does not match when the topic has extra trailing segments", () => {
    expect(matchTopic("sites/+/central/status", "sites/test-site/central/status/extra")).toBe(false);
  });

  it("does not match when the topic is shorter than the pattern", () => {
    expect(matchTopic("sites/+/central/telemetry/batch", "sites/test-site/central/telemetry")).toBe(false);
  });

  it("matches everything after a trailing # wildcard", () => {
    expect(matchTopic("sites/+/central/#", "sites/test-site/central/telemetry/batch")).toBe(true);
  });
});

describe("extractSiteId", () => {
  it("extracts the site id segment from a topic", () => {
    expect(extractSiteId("sites/test-site/central/status")).toBe("test-site");
  });

  it("preserves hyphens within the site id", () => {
    expect(extractSiteId("sites/sim-site-01/server/auth/request")).toBe("sim-site-01");
  });

  it("returns null for a topic that does not start with sites/", () => {
    expect(extractSiteId("other/test-site/central/status")).toBeNull();
  });
});
