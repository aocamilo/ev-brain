/**
 * Carga .env.test en process.env antes de que se instancie ningún
 * PrismaClient/ConfigService en los tests de integración/e2e. Parseo manual
 * (no se agrega la dependencia dotenv por unas pocas líneas KEY=VALUE).
 */
import { readFileSync } from "fs";
import { join } from "path";

const envPath = join(__dirname, "../../.env.test");
const content = readFileSync(envPath, "utf-8");

for (const line of content.split("\n")) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  const key = trimmed.slice(0, eq).trim();
  const value = trimmed.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
  process.env[key] = value;
}
