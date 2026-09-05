import type { Config } from "jest";

const config: Config = {
  rootDir: "test/integration",
  testEnvironment: "node",
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/../../tsconfig.json" }],
  },
  testRegex: ".*\\.spec\\.ts$",
  moduleFileExtensions: ["js", "json", "ts"],
  setupFiles: ["<rootDir>/../support/load-test-env.ts"],
  // Los specs comparten una sola Postgres real y cada uno trunca tablas
  // completas en beforeEach -- en paralelo, un worker le borra los fixtures
  // a otro a mitad de test.
  maxWorkers: 1,
};

export default config;
