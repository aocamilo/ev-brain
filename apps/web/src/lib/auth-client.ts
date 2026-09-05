import { createAuthClient } from "better-auth/react";
import { emailOTPClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  // Vacío: mismo origen vía el proxy de Vite (server.proxy en vite.config.ts)
  // -- evita el bloqueo de cookies cross-origin en Safari/ITP.
  baseURL: "",
  plugins: [emailOTPClient()],
});

export const { useSession, signIn, signOut } = authClient;
