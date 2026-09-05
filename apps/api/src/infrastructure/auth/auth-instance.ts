/**
 * Único punto donde se dispara el `import()` dinámico de "./auth" — y solo
 * la PRIMERA vez que alguien llama getAuthInstance(), nunca en tiempo de
 * construcción/inicio de módulo. Esto es lo que mantiene a better-auth
 * fuera del grafo de módulos de Jest: en los tests, SESSION_RESOLVER se
 * reemplaza por HeaderSessionResolver (ver test/support/test-app.ts), así
 * que esta función nunca se invoca bajo test.
 *
 * "import type" (no un import de valor) hacia "./auth" se borra en el
 * emit — no genera ningún require() en el JS compilado.
 */
import type { PrismaClient } from "@prisma/client";
import type { Auth } from "./auth";
import type { AuthEnvConfig } from "./auth-config";

let cached: Promise<Auth> | null = null;

export function getAuthInstance(prisma: PrismaClient, cfg: AuthEnvConfig): Promise<Auth> {
  if (!cached) {
    // La extensión ".js" es la convención de TypeScript bajo nodenext para
    // imports relativos (incluso apuntando a un archivo .ts) -- no es un
    // error, mapea correctamente en compilación.
    cached = import("./auth.js").then((mod) => mod.createAuth(prisma, cfg));
  }
  return cached;
}
