/**
 * Único archivo con imports estáticos de `better-auth` (ESM puro). Nunca se
 * importa desde `app.module.ts`/`main.ts` de forma estática ni desde nada
 * que Jest cargue — ver `auth-instance.ts`, que lo carga con `import()`
 * dinámico solo en el primer request real. Jest no soporta requerir ESM
 * (confirmado en el spike de la Fase 0: un import estático de este módulo
 * revienta con "Cannot use import statement outside a module").
 */
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { emailOTP } from "better-auth/plugins";
import type { PrismaClient } from "@prisma/client";
import type { AuthEnvConfig } from "./auth-config";

export function createAuth(prisma: PrismaClient, cfg: AuthEnvConfig) {
  const googleConfigured = Boolean(cfg.googleClientId && cfg.googleClientSecret);

  return betterAuth({
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    secret: cfg.secret,
    baseURL: cfg.baseURL,
    trustedOrigins: cfg.trustedOrigins,

    // Campos de negocio fusionados en el mismo User (ver plan aprobado,
    // "modelo de usuario fusionado"). input:false es el punto de seguridad
    // más importante de este archivo: sin eso, cualquier cliente podría
    // mandar role:"site_admin" o balanceCents:999999 en un update de perfil.
    user: {
      additionalFields: {
        siteId: { type: "string", required: false, input: false },
        role: { type: "string", required: false, input: false, defaultValue: "resident" },
        balanceCents: { type: "number", required: false, input: false, defaultValue: 0 },
      },
    },

    // Cuando lleguen las credenciales de Google, una cuenta que inicia
    // sesión con un email ya existente en User se VINCULA a ese usuario en
    // vez de crear una segunda identidad.
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
      },
    },

    // Condicional a propósito: con las env vacías, Better Auth arranca sin
    // el proveedor en vez de fallar por config inválida. El día que lleguen
    // las credenciales, el proveedor aparece solo (GET /auth-config lo
    // refleja), sin rebuild del front.
    socialProviders: googleConfigured
      ? {
          google: {
            clientId: cfg.googleClientId as string,
            clientSecret: cfg.googleClientSecret as string,
          },
        }
      : undefined,

    // Sin plugin no existe la ruta: con AUTH_EMAIL_OTP_ENABLED=false (producción)
    // no se puede pedir ni usar un código, solo entrar con Google.
    plugins: cfg.emailOtpEnabled
      ? [
          emailOTP({
            // El auto-registro queda bloqueado: un usuario que se auto-registra
            // por email no tiene siteId ni cargador asociado. El admin da de
            // alta al residente (ver prisma/seed.ts); el residente "reclama"
            // esa identidad iniciando sesión con el mismo email.
            disableSignUp: true,
            async sendVerificationOTP({ email, otp, type }) {
              if (cfg.otpTransport === "smtp") {
                throw new Error("AUTH_OTP_TRANSPORT=smtp todavía no implementado (falta MailerPort real)");
              }
              // eslint-disable-next-line no-console
              console.warn(`[AUTH OTP - DEV] ${type} para ${email}: ${otp}`);
            },
          }),
        ]
      : [],

    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 días
      updateAge: 60 * 60 * 24, // 1 día
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
