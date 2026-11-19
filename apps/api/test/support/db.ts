import { PrismaClient } from "@prisma/client";

// jest.integration.config.ts / jest.e2e.config.ts apuntan DATABASE_URL a
// ev_brain_test (ver .env.test) -- nunca a la base de desarrollo.
export const testPrisma = new PrismaClient();

export async function truncateAll(): Promise<void> {
  await testPrisma.$transaction([
    testPrisma.otaDeployment.deleteMany(),
    testPrisma.firmwareRelease.deleteMany(),
    testPrisma.walletTransaction.deleteMany(),
    testPrisma.telemetrySample.deleteMany(),
    testPrisma.chargingSession.deleteMany(),
    testPrisma.charger.deleteMany(),
    // Session/Account/Verification antes que User: FK con onDelete: Cascade
    // ya las arrastraría, pero ser explícitos evita sorpresas si eso cambia.
    testPrisma.session.deleteMany(),
    testPrisma.account.deleteMany(),
    testPrisma.verification.deleteMany(),
    testPrisma.user.deleteMany(),
    testPrisma.site.deleteMany(),
  ]);
}
