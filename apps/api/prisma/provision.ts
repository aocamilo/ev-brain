/**
 * Aprovisionamiento de producción (no usar el seed de prueba en un servidor
 * real). Idempotente: re-ejecutar actualiza en vez de duplicar.
 *
 * Dentro del contenedor (desde infra/prod/):
 *   docker compose exec api pnpm provision site --site-id conjunto-x --name "Conjunto X" \
 *       --max-a 100 --price-kwh 900
 *   docker compose exec api pnpm provision user --site-id conjunto-x --email admin@gmail.com \
 *       --name "Admin" --role site_admin
 *   docker compose exec api pnpm provision user --site-id conjunto-x --email vecino@gmail.com \
 *       --name "Vecino 101"
 *   docker compose exec api pnpm provision topup --email vecino@gmail.com --cop 5000000
 *   docker compose exec api pnpm provision firmware-chips   # completa el chip de releases viejos
 *   docker compose exec api pnpm provision list
 *
 * Los usuarios se crean acá porque el auto-registro está bloqueado: quien
 * entra con Google necesita que su email ya exista (ahí Better Auth vincula
 * la cuenta). Los cargadores se registran después desde el panel admin.
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { detectEspChip } from "../src/domain/firmware/firmware-release";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function parseArgs(argv: string[]): { cmd: string; opts: Record<string, string> } {
  const [cmd = "", ...rest] = argv;
  const opts: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i];
    if (!key.startsWith("--")) throw new Error(`argumento inesperado: ${key}`);
    const value = rest[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`falta valor para ${key}`);
    opts[key.slice(2)] = value;
    i++;
  }
  return { cmd, opts };
}

function need(opts: Record<string, string>, key: string): string {
  const v = opts[key];
  if (!v) throw new Error(`falta --${key}`);
  return v;
}

function num(opts: Record<string, string>, key: string, fallback: number): number {
  if (opts[key] === undefined) return fallback;
  const n = Number(opts[key]);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${key} debe ser un número > 0`);
  return n;
}

async function provisionSite(opts: Record<string, string>) {
  const mqttSiteId = need(opts, "site-id");
  if (!/^[a-z0-9-]+$/.test(mqttSiteId) || mqttSiteId === "api") {
    throw new Error("--site-id: solo a-z, 0-9 y '-' (es también el usuario MQTT)");
  }
  const maxA = num(opts, "max-a", 100); // tope para los cargadores EV
  const capacityA = num(opts, "capacity-a", Math.round(maxA * 1.2)); // acometida
  const data = {
    name: opts.name ?? mqttSiteId,
    maxSiteCurrentMa: Math.round(maxA * 1000),
    siteCapacityMa: Math.round(capacityA * 1000),
    safetyFactor: num(opts, "safety", 0.9),
    staticFallbackCurrentMa: Math.round(num(opts, "fallback-a", maxA / 2) * 1000),
    pricePerKwhCents: Math.round(num(opts, "price-kwh", 900) * 100),
  };
  const existing = await prisma.site.findUnique({ where: { mqttSiteId } });
  const site = existing
    ? await prisma.site.update({ where: { mqttSiteId }, data: pickDefined(opts, data) })
    : await prisma.site.create({ data: { mqttSiteId, ...data } });
  console.log(`${existing ? "actualizado" : "creado"}: sitio ${site.mqttSiteId} (${site.id})`);
  console.log(
    `  tope EV ${site.maxSiteCurrentMa / 1000} A, acometida ${site.siteCapacityMa / 1000} A, ` +
      `tarifa $${site.pricePerKwhCents / 100}/kWh`,
  );
  if (!existing) console.log(`  -> crear su credencial MQTT: ./scripts/mqtt-add-site.sh ${mqttSiteId}`);
}

// En un update solo se tocan los campos que se pasaron explícitamente.
function pickDefined<T extends Record<string, unknown>>(opts: Record<string, string>, data: T): Partial<T> {
  const flagFor: Record<string, string> = {
    name: "name",
    maxSiteCurrentMa: "max-a",
    siteCapacityMa: "capacity-a",
    safetyFactor: "safety",
    staticFallbackCurrentMa: "fallback-a",
    pricePerKwhCents: "price-kwh",
  };
  return Object.fromEntries(Object.entries(data).filter(([k]) => opts[flagFor[k]] !== undefined)) as Partial<T>;
}

async function provisionUser(opts: Record<string, string>) {
  const mqttSiteId = need(opts, "site-id");
  const email = need(opts, "email").trim().toLowerCase();
  const role = opts.role ?? "resident";
  if (role !== "resident" && role !== "site_admin") throw new Error("--role: resident | site_admin");
  const site = await prisma.site.findUnique({ where: { mqttSiteId } });
  if (!site) throw new Error(`no existe el sitio ${mqttSiteId} (crear con: provision site ...)`);

  const existing = await prisma.user.findUnique({ where: { email } });
  const user = existing
    ? await prisma.user.update({
        where: { email },
        data: { siteId: site.id, role, ...(opts.name ? { name: opts.name } : {}) },
      })
    : await prisma.user.create({
        data: { email, name: opts.name ?? email.split("@")[0], siteId: site.id, role, emailVerified: true },
      });
  console.log(`${existing ? "actualizado" : "creado"}: ${user.email} (${user.role}) en ${mqttSiteId} — id ${user.id}`);
}

// Recarga manual (pruebas / "free mode"): queda en el historial de la
// billetera como un topup confirmado, igual que uno de Wompi, para que el
// saldo y el historial cuadren. Atómico: transacción + incremento juntos.
async function topup(opts: Record<string, string>) {
  const email = need(opts, "email").trim().toLowerCase();
  const cop = num(opts, "cop", 0);
  if (!Number.isInteger(cop) || cop <= 0) throw new Error("--cop debe ser un entero de pesos > 0");
  const amountCents = cop * 100;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`no existe el usuario ${email}`);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.walletTransaction.create({
      data: {
        userId: user.id,
        amountCents,
        type: "topup",
        status: "confirmed",
        provider: "manual",
        providerReference: `manual-${randomUUID()}`,
      },
    });
    return tx.user.update({ where: { id: user.id }, data: { balanceCents: { increment: amountCents } } });
  });
  console.log(`recarga manual: +$${cop.toLocaleString("es-CO")} a ${email} -> saldo $${(updated.balanceCents / 100).toLocaleString("es-CO")}`);
}

// Releases subidos antes de que se guardara el chip: se lee del binario.
async function firmwareChips() {
  const dir = process.env.FIRMWARE_STORAGE_DIR || "./var/firmware";
  const pending = await prisma.firmwareRelease.findMany({ where: { chip: "desconocido" } });
  for (const r of pending) {
    const path = isAbsolute(r.storagePath) ? r.storagePath : join(dir, r.storagePath);
    const chip = detectEspChip(new Uint8Array(await readFile(path)));
    await prisma.firmwareRelease.update({ where: { id: r.id }, data: { chip } });
    console.log(`${r.target} ${r.version}: ${chip}`);
  }
  if (pending.length === 0) console.log("(nada que completar)");
}

async function list() {
  const sites = await prisma.site.findMany({ include: { users: true, chargers: true }, orderBy: { createdAt: "asc" } });
  for (const s of sites) {
    console.log(`${s.mqttSiteId}  "${s.name}"  central=${s.centralStatus}  fw=${s.centralFwVersion ?? "-"}`);
    for (const u of s.users) console.log(`   ${u.role.padEnd(10)} ${u.email}  saldo $${(u.balanceCents / 100).toFixed(0)}`);
    for (const c of s.chargers) console.log(`   cargador ${c.chargerId}  ${c.status}  ${c.maxCurrentMa / 1000} A`);
  }
  if (sites.length === 0) console.log("(sin sitios)");
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (cmd === "site") return provisionSite(opts);
  if (cmd === "user") return provisionUser(opts);
  if (cmd === "topup") return topup(opts);
  if (cmd === "firmware-chips") return firmwareChips();
  if (cmd === "list") return list();
  console.log("uso: provision site|user|topup|list [--opciones]  (ver encabezado de prisma/provision.ts)");
  process.exitCode = 1;
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
