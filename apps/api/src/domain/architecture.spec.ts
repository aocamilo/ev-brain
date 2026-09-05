import { readdirSync, readFileSync } from "fs";
import { join } from "path";

const FORBIDDEN = ["@nestjs/", "@prisma/client", "'mqtt'", '"mqtt"', "better-auth"];

function tsFilesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsFilesUnder(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".spec.ts") ? [full] : [];
  });
}

describe("domain layer boundaries", () => {
  it("never imports NestJS, Prisma, or mqtt directly", () => {
    const offenders: string[] = [];
    for (const file of tsFilesUnder(__dirname)) {
      const content = readFileSync(file, "utf-8");
      if (FORBIDDEN.some((needle) => content.includes(needle))) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
