export interface AuthEnvConfig {
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  googleClientId?: string;
  googleClientSecret?: string;
  otpTransport: "log" | "smtp";
}

export function loadAuthConfig(): AuthEnvConfig {
  return {
    secret: process.env.BETTER_AUTH_SECRET ?? "",
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    trustedOrigins: [process.env.WEB_ORIGIN ?? "http://localhost:5173"],
    googleClientId: process.env.GOOGLE_CLIENT_ID || undefined,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || undefined,
    otpTransport: process.env.AUTH_OTP_TRANSPORT === "smtp" ? "smtp" : "log",
  };
}
