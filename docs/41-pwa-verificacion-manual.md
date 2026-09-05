# Verificación manual de la PWA (`apps/web`)

Recorrido de punta a punta para confirmar que la PWA habla de verdad con la API, la API con el broker MQTT, y el broker con la ESP32 Central física — mismo espíritu que [`docs/72-conectar-central-al-broker.md`](./72-conectar-central-al-broker.md), pero desde el navegador en vez de `curl`.

**Estado de esta verificación**: el login (OTP → cookie de sesión real → `/me/summary` autenticado) y el bloqueo de auto-registro se confirmaron en esta sesión con `curl` a través del proxy de Vite, simulando exactamente las llamadas que hace el cliente de Better Auth (ver la sección "Ya confirmado" abajo). Los pasos que requieren un navegador real, la ESP32 Central física conectada, o instalar la PWA en un teléfono quedan pendientes de correr — este documento es el runbook para hacerlo, no un registro de resultados ya obtenidos.

## Requisitos previos

- Todo lo de [`docs/72`](./72-conectar-central-al-broker.md): Docker Compose arriba, migraciones y seed corridos, ESP32 Central con WiFi configurado y apuntando al broker.
- `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` vacíos en `.env` está bien — el botón de Google simplemente no aparece (`GET /auth-config` → `googleEnabled: false`).
- `AUTH_OTP_TRANSPORT=log` en `.env` (default) para poder leer el código OTP en la consola de la API en vez de configurar SMTP.

```bash
pnpm compose:up
pnpm db:migrate && pnpm db:seed
pnpm dev        # API en :3000, sin AUTH_DEV_HEADER -- login real
pnpm dev:web    # PWA en :5173
```

## Ya confirmado (esta sesión, vía curl a través del proxy de Vite)

```bash
curl -s http://localhost:5173/auth-config
# {"googleEnabled":false}

curl -s -X POST -H "Content-Type: application/json" \
  -d '{"email":"residente@test.local","type":"sign-in"}' \
  http://localhost:5173/api/auth/email-otp/send-verification-otp
# {"success":true} -- y en el log de la API: "[AUTH OTP - DEV] sign-in para residente@test.local: NNNNNN"

curl -s -c cookies.txt -X POST -H "Content-Type: application/json" \
  -d '{"email":"residente@test.local","otp":"NNNNNN"}' \
  http://localhost:5173/api/auth/sign-in/email-otp
# 200, Set-Cookie: better-auth.session_token=... (HttpOnly, SameSite=Lax)

curl -s -b cookies.txt http://localhost:5173/me/summary
# 200 con el resumen completo del residente sembrado

# Email no dado de alta: mismo {"success":true} genérico (sin enumeración de
# usuarios), pero SIN log de OTP -- disableSignUp bloqueó el envío real.
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"email":"nadie@test.local","type":"sign-in"}' \
  http://localhost:5173/api/auth/email-otp/send-verification-otp
```

Esto confirma que el contrato entre `apps/web/src/lib/auth-client.ts` y la API es correcto de punta a punta a nivel HTTP. Lo que falta es ejercitarlo desde la UI real y contra hardware real.

## Pendiente de correr (requiere navegador + ESP32 Central física)

### 1. Login desde el navegador

Abrir `http://localhost:5173` → redirige a `/login`. Ingresar `residente@test.local`, copiar el código del log de la API, confirmar que entra a `/app` y ve su resumen (saldo, cargador, sin sesión activa).

### 2. Rechazo de email no registrado

Repetir con un correo que no esté en el seed. Debe quedarse en el paso de OTP (o mostrar error al verificar) sin crear sesión. Confirmar en Postgres que no se creó una fila nueva en `User`:

```bash
docker compose exec postgres psql -U postgres -d ev_brain -c "select count(*) from \"User\";"
```

### 3. Carga real desde la PWA

Con la ESP32 Central conectada (ver `docs/72`), en `/app` hacer clic en "Iniciar carga". Mientras tanto, en otra terminal:

```bash
docker compose exec mosquitto mosquitto_sub -v -t 'sites/#'
```

Debe aparecer un `auth/response` con `authorized:true`. La tarjeta de carga debe pasar de "autorizando…" a "cargando" cuando `/me/summary` confirme `activeSession` (no antes). La corriente en vivo debe aparecer en la UI a los ~5s (ventana de telemetría de la central).

### 4. Detener y verificar saldo + historial

Clic en "Detener carga". Confirmar que el saldo mostrado baja y que la sesión aparece en la tabla de historial con la energía y el costo reales (no los estimados que se veían mientras cargaba).

### 5. Cambiar la tarifa desde el admin — el paso que cierra PWA → API → MQTT → hardware

Login como `admin@test.local` (rol `site_admin`, ver `apps/api/prisma/seed.ts`) → `/admin` → cambiar la tarifa por kWh en el formulario de configuración → confirmar el diálogo (muestra antes/después en amperios). Verificar:

```bash
docker compose exec mosquitto mosquitto_sub -v -t 'sites/+/central/config' -W 3
```

Y en la consola serial de la ESP32 Central, que `main.py::_on_config` aplicó el nuevo valor (mismo patrón que la sección "Resultado" de `docs/72`).

### 6. Corte remoto desde la tabla de cargadores

En `/admin`, botón "Cortar" sobre un cargador con una sesión activa. Confirmar `commands/stop` real en `mosquitto_sub` y que la central corta el cargador correspondiente.

### 7. Instalar la PWA y persistencia de sesión

En un navegador compatible (Chrome/Edge en desktop, o Safari en iPhone vía "Compartir → Añadir a pantalla de inicio"), instalar la PWA. Cerrar y reabrir la app instalada — la sesión debe seguir activa (cookie persistida, `useSession` resuelve sin volver a pedir login). En iOS, si el ícono en pantalla de inicio no se ve bien: el `apple-touch-icon` actual es un SVG (`public/pwa-icon.svg`), e iOS suele preferir un PNG explícito — pendiente generar uno si hace falta.

## Notas para producción (no aplica en este recorrido local)

En producción, PWA y API estarán en orígenes distintos — hace falta configurar `WEB_ORIGIN`/`trustedOrigins` con el dominio real y servir ambos bajo HTTPS (Better Auth exige `Secure` en las cookies de sesión fuera de `localhost`).
