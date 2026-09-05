/**
 * Idempotente (upsert) y con UUIDs fijos a propósito: los curl de
 * verificación manual (docs/72-conectar-central-al-broker.md) no deben
 * cambiar entre corridas de `pnpm db:seed`.
 *
 * Los valores de Site están calcados de firmware/central/config.json para
 * que el `config` retained que publica la API no contradiga lo que la
 * central real ya tiene configurado.
 *
 * Los tres usuarios se siembran directo en la base, no vía Better Auth: el
 * auto-registro queda bloqueado (emailOTP disableSignUp) porque un usuario
 * que se auto-registra no tiene forma de saber a qué sitio/cargador
 * pertenece — el admin da de alta al residente, que después "reclama" esa
 * identidad iniciando sesión con el mismo email.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SITE_ID = "00000000-0000-0000-0000-000000000001";
const RESIDENT_USER_ID = "00000000-0000-0000-0000-0000000000a1";
const LOW_BALANCE_USER_ID = "00000000-0000-0000-0000-0000000000a2";
const ADMIN_USER_ID = "00000000-0000-0000-0000-0000000000a3";

async function main() {
  const site = await prisma.site.upsert({
    where: { id: SITE_ID },
    update: {},
    create: {
      id: SITE_ID,
      mqttSiteId: "test-site",
      name: "Conjunto de prueba",
      maxSiteCurrentMa: 120_000,
      siteCapacityMa: 140_000,
      safetyFactor: 0.9,
      staticFallbackCurrentMa: 60_000,
      pricePerKwhCents: 900,
    },
  });

  const resident = await prisma.user.upsert({
    where: { id: RESIDENT_USER_ID },
    update: {},
    create: {
      id: RESIDENT_USER_ID,
      siteId: site.id,
      email: "residente@test.local",
      name: "Residente de Prueba",
      emailVerified: true,
      role: "resident",
      balanceCents: 50_000, // quota ≈ floor(50000*1000/900) = 55555 Wh
    },
  });

  await prisma.charger.upsert({
    where: { siteId_chargerId: { siteId: site.id, chargerId: 2 } },
    update: {},
    create: {
      siteId: site.id,
      chargerId: 2, // el primer charger_id real que asigna la central (0/1 reservados)
      userId: resident.id,
      maxCurrentMa: 16_000,
      status: "enabled",
    },
  });

  const lowBalanceUser = await prisma.user.upsert({
    where: { id: LOW_BALANCE_USER_ID },
    update: {},
    create: {
      id: LOW_BALANCE_USER_ID,
      siteId: site.id,
      email: "saldo-bajo@test.local",
      name: "Residente Saldo Bajo",
      emailVerified: true,
      role: "resident",
      balanceCents: 100, // por debajo del mínimo otorgable -> deniega insufficient_balance
    },
  });

  await prisma.charger.upsert({
    where: { siteId_chargerId: { siteId: site.id, chargerId: 3 } },
    update: {},
    create: {
      siteId: site.id,
      chargerId: 3,
      userId: lowBalanceUser.id,
      maxCurrentMa: 16_000,
      status: "disabled", // fixture para probar el camino de deny charger_disabled
    },
  });

  const admin = await prisma.user.upsert({
    where: { id: ADMIN_USER_ID },
    update: {},
    create: {
      id: ADMIN_USER_ID,
      siteId: site.id,
      email: "admin@test.local",
      name: "Administrador del Conjunto",
      emailVerified: true,
      role: "site_admin",
      balanceCents: 0,
    },
  });

  console.log("Seed listo.");
  console.log(`  site:              ${site.id} (mqttSiteId=${site.mqttSiteId})`);
  console.log(`  residente:         ${resident.id} <${resident.email}> (saldo $${centsDisplay(resident.balanceCents)})`);
  console.log(`  saldo bajo:        ${lowBalanceUser.id} <${lowBalanceUser.email}>`);
  console.log(`  admin del sitio:   ${admin.id} <${admin.email}>`);
  console.log("");
  console.log("Login (dev, OTP por email — código impreso en el log de la API):");
  console.log(`  ${resident.email}  |  ${lowBalanceUser.email}  |  ${admin.email}`);
  console.log("");
  console.log("Probar inicio de carga (modo dev con header, ver AUTH_DEV_HEADER):");
  console.log(
    `  curl -i -XPOST http://localhost:3000/me/charger/start -H "x-user-id: ${resident.id}"`,
  );
}

function centsDisplay(cents: number): string {
  return (cents / 100).toFixed(2);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
