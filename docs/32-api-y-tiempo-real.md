# API y tiempo real

Estado real de `apps/api` a la fecha (ver el plan de implementación en `docs/superpowers/specs/` para el detalle de cada decisión). Sin multi-tenancy: un solo `Site` de prueba, así que ninguna ruta lleva `:siteId` — se deriva de `user.siteId` en la sesión.

## REST

**Residente** (requiere sesión, cualquier rol)
- `GET /me/summary` — una sola llamada con todo lo que necesita el dashboard: usuario, sitio, cargador, sesión activa con energía/costo *estimados*, última lectura en vivo. Deliberadamente una sola respuesta agregada en vez de 3 queries independientes, para no tener estados desincronizados en cada poll.
- `GET /me/sessions?limit&offset` — historial paginado de sesiones cerradas.
- `GET /me/balance` — se conserva por compatibilidad con `docs/72` y el e2e original.
- `POST /me/charger/start` — dispara `AuthorizeChargeUseCase` (el mismo caso de uso que atiende `auth/request` por MQTT). Responde 202 con la *decisión* de autorización; la sesión real la abre la central al confirmar por MQTT — la UI no debe asumir "cargando" hasta que `/me/summary` confirme `activeSession`.
- `POST /me/charger/stop`

**Administrador de conjunto** (requiere sesión + `role: site_admin`, ver `SiteAdminGuard`)
- `GET /admin/site`, `PATCH /admin/site` — valida con `domain/site/site-config-policy.ts` (seguridad eléctrica: `0 < safetyFactor ≤ 1`, `maxSiteCurrentMa ≤ siteCapacityMa`, `staticFallbackCurrentMa ≤ maxSiteCurrentMa`) y, si es válido, persiste y **republica `central/config` retained** por MQTT reusando `PublishSiteConfigUseCase`. Un patch inválido no persiste ni publica nada.
- `GET /admin/chargers`, `PATCH /admin/chargers/:chargerId` (habilitar/deshabilitar, cambiar `maxCurrentMa`), `POST /admin/chargers/:chargerId/stop` (corte remoto, dispara `commands/stop`).

**Público**
- `GET /auth-config` → `{ googleEnabled }` — para que el botón de Google en el login solo aparezca cuando hay credenciales configuradas.
- `POST/GET /api/auth/*` — montado por Better Auth (`infrastructure/auth/mount-auth-handler.ts`).

Fuera de alcance todavía (anotado, no implementado): endpoints de super-admin (alta/baja de conjuntos), alta/baja de residentes desde el admin, `POST /me/wallet/topup` (WOMPI, ver `docs/33-pagos-wompi.md`).

## Tiempo real: polling, no WebSocket

Se descartó el gateway WebSocket planeado originalmente en favor de **polling con TanStack Query** (`refetchInterval`) desde `apps/web` — más simple de operar y suficiente para la cadencia real de los datos:

- `useResidentSummary`: 5s con sesión activa (empata con la ventana de telemetría de la central, `docs/20-protocolo-mqtt.md` — pedir más rápido no trae dato nuevo), 15s sin sesión.
- `useAdminChargers`: 5s (dato vivo, corte remoto debe verse pronto).
- `useAdminSite`: 30s (el estado de la central cambia por acción humana o LWT, no por telemetría).
- El historial de sesiones no hace polling: se invalida cuando termina una carga.

```mermaid
flowchart LR
    Central -->|MQTT| Broker --> API
    PWA -->|GET /me/summary cada 5-15s| API
```

Si en el futuro la cadencia de 5s deja de alcanzar (por ejemplo, más de un cargador por residente, o un requisito de latencia menor), un gateway WebSocket sigue siendo la vía natural de escalar — la superficie de `/me/summary` ya está diseñada como un único payload agregado, fácil de reusar como el primer mensaje de un canal push.

## Autenticación

**Better Auth**, con el modelo de usuario fusionado: la tabla `User` de negocio (`siteId`, `role`, `balanceCents`) es también la tabla de identidad de Better Auth (`name`, `emailVerified`, `image`, relaciones `Session`/`Account`). Método de login: `emailOTP` (código de 6 dígitos, `disableSignUp: true` — un usuario no se auto-registra, el admin lo da de alta antes con `siteId` y (opcionalmente) un cargador asignado). Google queda registrado condicionalmente como proveedor social (solo si `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` están presentes) — hoy vacío en `.env`, sin credenciales reales todavía.

La sesión es una cookie `HttpOnly`/`SameSite=Lax` (`better-auth.session_token`), nunca un JWT en `localStorage`. `apps/web` habla con la API a través del proxy de Vite (mismo origen en dev) para que la cookie no choque con el bloqueo de terceros de Safari/ITP — relevante porque es una PWA instalable.

Las centrales se autentican al broker MQTT con credenciales propias por conjunto (no comparten el mismo mecanismo de auth que los usuarios humanos) — detalle en [60-seguridad.md](./60-seguridad.md).

`SessionGuard` resuelve la sesión en cada request (`SessionResolverPort`, implementación real `BetterAuthSessionResolver`); `SiteAdminGuard` añade el chequeo de rol para las rutas `/admin/*` (`domain/authorization/role-policy.ts::canAdministerSite`). Para pruebas y para el flujo manual de `docs/72` sin abrir un navegador existe `HeaderSessionResolver` (lee `x-user-id`), activo siempre en tests y en dev solo con `AUTH_DEV_HEADER=true`.
