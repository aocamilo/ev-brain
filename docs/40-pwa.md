# PWA (`apps/web`)

## Por qué PWA

Evita la fricción y el costo recurrente de publicar y mantener apps nativas en App Store/Play Store para un producto de nicho (residentes de conjuntos con cargador EV). Instalable desde el navegador, se actualiza sin fricción de tienda.

## Stack

Vite 8 + React 19 + TypeScript, Tailwind v4 (`@tailwindcss/vite`, config CSS-first), **shadcn/ui** (base Radix, preset Nova) para los componentes, **TanStack Query v5** para datos remotos y polling, **React Router** en modo declarativo, **Better Auth** (`better-auth/react`) para la sesión, `vite-plugin-pwa` para el manifest y el service worker.

Estructura (`apps/web/src/`):
```
lib/          auth-client.ts  api-client.ts  api-types.ts  query-client.ts  format.ts  roles.ts
hooks/        use-resident-summary.ts  use-resident-sessions.ts  use-charge-actions.ts
              use-admin-site.ts  use-admin-chargers.ts  use-auth-config.ts
components/   ui/ (shadcn)  app-shell.tsx  protected-route.tsx  role-route.tsx
features/
  auth/       login-page.tsx (email → OTP, botón de Google condicional a /auth-config)
  resident/   resident-dashboard.tsx  balance-card.tsx  charge-card.tsx  session-history-table.tsx
  admin/      admin-dashboard.tsx  chargers-table.tsx  site-config-form.tsx
```

## Vistas por rol implementadas

**Residente** (`/app`)
- Saldo actual y tarifa vigente.
- Estado del cargador propio y, si hay una sesión activa: corriente en vivo, corriente otorgada, energía y costo estimados.
- Botón de iniciar/detener carga — al iniciar, la UI muestra "autorizando…" y solo pasa a "cargando" cuando `GET /me/summary` confirma `activeSession` (la sesión real la abre la central, no el `POST`). Los motivos de rechazo (`insufficient_balance`, `charger_disabled`, `already_charging`, etc.) se traducen en `lib/format.ts::describeRejection`.
- Historial de sesiones cerradas, paginado.

**Administrador de conjunto** (`/admin`, requiere `role: site_admin`)
- Tabla de cargadores: habilitar/deshabilitar, corte remoto.
- Formulario de configuración del sitio (corriente máxima, factor de seguridad, respaldo estático, tarifa) — pide confirmación explícita (`AlertDialog`, mostrando antes/después en amperios) antes de guardar, porque el `PATCH` se aplica de verdad en la ESP32 física.
- Alerta si la central está desconectada (`centralStatus !== "online"`).

Fuera de alcance todavía: recarga de saldo (WOMPI, ver `docs/33-pagos-wompi.md`), gestión de residentes desde el admin (alta/baja de usuarios), super-admin y selector de conjunto (un solo `Site` por ahora).

## Tiempo real: polling

Ver el detalle de intervalos en [32-api-y-tiempo-real.md](./32-api-y-tiempo-real.md). No hay WebSocket todavía — se descartó a favor de `refetchInterval` de TanStack Query por simplicidad operativa.

## Autenticación

Login por **email + código OTP de 6 dígitos** (`better-auth/client/plugins::emailOTPClient`), con un botón de Google que solo aparece si `GET /auth-config` reporta `googleEnabled: true` (hoy `false`: no hay credenciales de Google configuradas todavía). Un email no dado de alta por el admin recibe el mismo `{"success":true}` genérico al pedir el código (sin enumeración de usuarios) pero nunca llega a tener sesión — `disableSignUp: true` en el servidor.

En desarrollo, `apps/web` habla con la API a través del **proxy de Vite** (`/api`, `/me`, `/admin`, `/auth-config` → `localhost:3000`), no con CORS cross-origin — evita el bloqueo de cookies de terceros de Safari/ITP, relevante para una PWA instalable en iPhone.

## Service worker / instalabilidad

`vite-plugin-pwa` en modo `generateSW`, `registerType: "autoUpdate"`. **Solo el shell se precachea** (JS/CSS/HTML del build + ícono + manifest) — sin `runtimeCaching` configurado, ningún `fetch` a `/me`, `/admin` o `/api/auth` pasa por el service worker, así que los datos en vivo nunca se sirven desde caché. `navigateFallbackDenylist` excluye esas mismas rutas de la navegación de fallback SPA.

El ícono actual (`public/pwa-icon.svg`) es un SVG simple, suficiente para Chrome/Android; iOS suele preferir un PNG explícito para `apple-touch-icon` — pendiente si el ícono en pantalla de inicio de iPhone no se ve bien (ver verificación manual en `docs/41-pwa-verificacion-manual.md`).
