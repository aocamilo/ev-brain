export interface AuthEnvConfig {
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  googleClientId?: string;
  googleClientSecret?: string;
  otpTransport: "log" | "smtp";
  /** false = sin login por código al correo (producción: solo Google). */
  emailOtpEnabled: boolean;
}

export function loadAuthConfig(): AuthEnvConfig {
  return {
    secret: process.env.BETTER_AUTH_SECRET ?? "",
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    trustedOrigins: [process.env.WEB_ORIGIN ?? "http://localhost:5173"],
    googleClientId: process.env.GOOGLE_CLIENT_ID || undefined,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || undefined,
    otpTransport: process.env.AUTH_OTP_TRANSPORT === "smtp" ? "smtp" : "log",
    emailOtpEnabled: process.env.AUTH_EMAIL_OTP_ENABLED !== "false",
  };
}
