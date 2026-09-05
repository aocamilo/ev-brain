import { INestApplication } from "@nestjs/common";
import { PrismaService } from "../persistence/prisma.service";
import { getAuthInstance } from "./auth-instance";
import { loadAuthConfig } from "./auth-config";

/**
 * Monta el handler de Better Auth directo sobre la instancia Express de
 * Nest, ANTES de cualquier express.json() -- Better Auth necesita el body
 * crudo, y con json() montado antes el cliente se queda colgado en
 * "pending" (caveat documentado del propio proyecto). Por eso
 * NestFactory.create(AppModule, { bodyParser: false }) en main.ts, y por
 * qué esta función se llama antes de agregar el json() para el resto de
 * las rutas.
 *
 * "*" (no "*splat"): Express 4, que es lo que usa este repo
 * (@nestjs/platform-express ^10.4.0).
 */
export async function mountAuthHandler(app: INestApplication): Promise<void> {
  const { toNodeHandler } = await import("better-auth/node");
  const prisma = app.get(PrismaService);
  const auth = await getAuthInstance(prisma, loadAuthConfig());

  const express = app.getHttpAdapter().getInstance();
  express.all("/api/auth/*", toNodeHandler(auth));
}
