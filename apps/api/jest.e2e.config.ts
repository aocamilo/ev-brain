import type { Config } from "jest";

const config: Config = {
  rootDir: "test/e2e",
  testEnvironment: "node",
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/../../tsconfig.json" }],
  },
  testRegex: ".*\\.e2e-spec\\.ts$",
  moduleFileExtensions: ["js", "json", "ts"],
  testTimeout: 20000,
  setupFiles: ["<rootDir>/../support/load-test-env.ts"],
  // Mismo motivo que jest.integration.config.ts: un solo broker/Postgres
  // real compartido, truncateAll() es global.
  maxWorkers: 1,
};

export default config;
