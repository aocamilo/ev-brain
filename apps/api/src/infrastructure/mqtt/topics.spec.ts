import { buildTopic, extractSiteId, matchTopic } from "./topics";

describe("buildTopic", () => {
  it("builds the auth/response topic for a given site", () => {
    expect(buildTopic("server_auth_response", "test-site")).toBe("sites/test-site/server/auth/response");
  });

  it("builds the telemetry batch topic for a given site", () => {
    expect(buildTopic("central_telemetry_batch", "test-site")).toBe("sites/test-site/central/telemetry/batch");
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
