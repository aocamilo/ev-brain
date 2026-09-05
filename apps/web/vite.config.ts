import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const API_ORIGIN = "http://localhost:3000";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["pwa-icon.svg"],
      manifest: {
        name: "EV-Brain",
        short_name: "EV-Brain",
        description: "Carga y administración de cargadores EV del conjunto residencial",
        theme_color: "#7e14ff",
        background_color: "#16171d",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/pwa-icon.svg", sizes: "512x512", type: "image/svg+xml", purpose: "any" },
          { src: "/pwa-icon.svg", sizes: "512x512", type: "image/svg+xml", purpose: "maskable" },
        ],
      },
      workbox: {
        // Solo el shell (JS/CSS/HTML del build) se precachea. Sin
        // runtimeCaching, ningún fetch a /me, /admin o /api/auth pasa por
        // el service worker -- los datos en vivo nunca vienen de caché.
        navigateFallbackDenylist: [/^\/api\//, /^\/me(\/|$)/, /^\/admin(\/|$)/, /^\/auth-config/],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    // Better Auth recomienda reverse proxy para que la cookie de sesión
    // quede same-origin -- relevante en particular para Safari/iOS (PWA
    // instalable). changeOrigin reescribe Host, no Origin: localhost:5173
    // igual tiene que estar en trustedOrigins de la API.
    proxy: {
      "/api": { target: API_ORIGIN, changeOrigin: true },
      "/me": { target: API_ORIGIN, changeOrigin: true },
      "/admin": { target: API_ORIGIN, changeOrigin: true },
      "/auth-config": { target: API_ORIGIN, changeOrigin: true },
    },
  },
});
