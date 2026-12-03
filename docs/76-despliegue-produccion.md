# Despliegue en producción (Hetzner, un VPS)

Todo corre en un VPS con `docker compose` (`infra/prod/`):

```
Internet ──▶ Caddy :80/:443 (HTTPS automático Let's Encrypt)
               ├─ /api/* /firmware/* /payments/*             → API :3000
               ├─ /admin* /me* /auth-config  (fetch del front) → API :3000
               └─ todo lo demás (y navegaciones a /admin)     → PWA estática
         ──▶ Mosquitto :8883 (TLS, usuario por conjunto, ACL sites/<site>/#)
                          ▲ el maestro de cada conjunto conecta SALIENTE
API ──▶ Postgres (solo red interna, backup diario)
```

**Sin dominio todavía:** usamos `<ip-con-guiones>.sslip.io` (p. ej. `5-75-12-34.sslip.io` → `5.75.12.34`). Es un DNS público que resuelve a la IP, así que Caddy saca un certificado real y Google OAuth/Wompi lo aceptan (Google **no** acepta una IP pelada como redirect). Al tener dominio se cambia una variable (ver [Cambiar al dominio definitivo](#cambiar-al-dominio-definitivo)).

| Archivo | Qué es |
|---|---|
| `infra/prod/docker-compose.yml` | Postgres, Mosquitto, API, Caddy (+PWA) |
| `apps/api/Dockerfile` | API; al arrancar corre `prisma migrate deploy` |
| `infra/prod/web.Dockerfile` + `Caddyfile` | Compila la PWA y la sirve con Caddy (proxy a la API, mismo origen → cookies OK en iPhone) |
| `infra/prod/mosquitto/{mosquitto.conf,acl}` | Broker sin anónimos, TLS en 8883 |
| `infra/prod/scripts/init.sh` | Primera vez: `.env` con secretos, certificados MQTT, usuario `api` del broker |
| `infra/prod/scripts/mqtt-add-site.sh` | Credencial MQTT de un conjunto |
| `infra/prod/scripts/backup-db.sh` / `deploy.sh` | Backup diario / actualizar |
| `apps/api/prisma/provision.ts` | Alta de conjunto y usuarios (`pnpm provision ...`) |

---

## Paso a paso

### 1. Crear el servidor en Hetzner (≈10 min)

1. [console.hetzner.cloud](https://console.hetzner.cloud) → nuevo proyecto `pintuev`.
2. **Add Server**:
   - Ubicación: *Ashburn (US-East)* — la más cercana a Colombia (≈60–80 ms). Si no está disponible, *Hillsboro*.
   - Imagen: **Ubuntu 24.04**.
   - Tipo: **CPX11** o **CX22** (2 vCPU, 2–4 GB) — sobra para varios conjuntos.
   - **SSH key**: pegar tu llave pública (`cat ~/.ssh/id_ed25519.pub`; si no tienes: `ssh-keygen -t ed25519`).
   - Networking: IPv4 + IPv6.
3. **Firewalls → Create firewall** `pintuev-web`, reglas *inbound* TCP: `22`, `80`, `443`, `8883` y UDP `443`. Aplicarlo al servidor.
4. Anotar la IPv4, p. ej. `5.75.12.34` → tu host será `5-75-12-34.sslip.io`. Verifica desde tu Mac: `dig +short 5-75-12-34.sslip.io` debe devolver la IP.

### 2. Preparar el servidor (≈5 min)

```bash
ssh root@5.75.12.34

apt update && apt -y upgrade
curl -fsSL https://get.docker.com | sh          # Docker + compose plugin
timedatectl set-timezone America/Bogota
# Swap de 2 GB: el build de la PWA/Nest en un VPS de 2 GB lo necesita
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

### 3. Traer el código

**Opción usada en producción (push directo, sin llaves en GitHub):** el servidor tiene su propio repo y se le hace `git push` desde el Mac.

```bash
# en el servidor
git init -b main /opt/ev-brain && cd /opt/ev-brain
git config receive.denyCurrentBranch updateInstead
git symbolic-ref HEAD refs/heads/<rama-que-se-despliega>
# en el Mac
git remote add prod ssh://root@<IP>/opt/ev-brain
git push prod <rama-que-se-despliega>
```

Desplegar una versión nueva: `git push prod <rama> && ssh root@<IP> /opt/ev-brain/infra/prod/scripts/deploy.sh`.

**Alternativa (el servidor clona desde GitHub):** el repo es privado, usa una *deploy key* de solo lectura.

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub
# GitHub → repo ev-brain → Settings → Deploy keys → Add (sin permiso de escritura)
cat >> ~/.ssh/config <<'EOF'
Host github.com
  IdentityFile ~/.ssh/github_deploy
EOF
git clone git@github.com:aocamilo/ev-brain.git /opt/ev-brain
cd /opt/ev-brain/infra/prod
```

> Los cambios de firmware/OTA/kit de despliegue tienen que estar commiteados y pusheados antes de este paso.

### 4. Inicializar secretos y broker

```bash
./scripts/init.sh 5-75-12-34.sslip.io
```

Crea `infra/prod/.env` (secretos aleatorios, `chmod 600`), la CA y el certificado del broker en `mosquitto/certs/`, y el usuario `api` del broker.

### 5. Google OAuth

1. [console.cloud.google.com](https://console.cloud.google.com) → proyecto nuevo `pintuev`.
2. **APIs y servicios → Pantalla de consentimiento OAuth**: tipo *Externo*, nombre "PINTU EV", tu correo de soporte. Mientras esté en modo *Prueba*, solo entran los correos que agregues en **Usuarios de prueba** (sirve para el piloto; para abrirlo a todos, *Publicar app* — con alcances básicos no requiere verificación).
3. **Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web**:
   - Orígenes JavaScript autorizados: `https://5-75-12-34.sslip.io`
   - URI de redireccionamiento autorizados: `https://5-75-12-34.sslip.io/api/auth/callback/google`
4. Copiar *Client ID* y *Client secret* a `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` en `.env` (`nano .env`).

### 6. Wompi (sandbox por ahora)

La API **no arranca sin las 3 llaves de Wompi**.

1. [comercios.wompi.co](https://comercios.wompi.co) → modo *Pruebas* → **Desarrolladores**: copiar llave pública (`pub_test_…`), *secreto de integridad* y *secreto de eventos* a `WOMPI_*` en `.env`.
2. Ahí mismo, **URL de eventos**: `https://5-75-12-34.sslip.io/payments/webhooks/wompi`.
3. `WOMPI_REDIRECT_URL` se puede dejar vacío (vuelve a `/app`).

Al aprobarse el KYC: cambiar a las llaves `pub_prod_…` (la API detecta el ambiente por el prefijo) y registrar la misma URL de eventos en modo producción.

### 7. Levantar

```bash
docker compose up -d --build        # el primer build tarda ~5–8 min
docker compose ps                    # los 4 servicios "running"
docker compose logs -f api           # debe verse "api listening on :3000" y la conexión MQTT
```

Verificar desde tu Mac:

```bash
curl -s https://5-75-12-34.sslip.io/auth-config     # {"googleEnabled":true,...}
open https://5-75-12-34.sslip.io                     # PWA con candado válido
```

### 8. Dar de alta el conjunto y las personas

```bash
# Conjunto: site-id = identificador MQTT (a-z, 0-9, '-'); tope EV en amperios; tarifa en pesos/kWh
docker compose exec api pnpm provision site --site-id conjunto-piloto --name "Conjunto Piloto" \
  --max-a 100 --price-kwh 900

# Admin del conjunto (su correo de Google) y residentes
docker compose exec api pnpm provision user --site-id conjunto-piloto --email tu@gmail.com --name "Camilo" --role site_admin
docker compose exec api pnpm provision user --site-id conjunto-piloto --email vecino@gmail.com --name "Apto 101"

docker compose exec api pnpm provision list
```

Solo pueden entrar correos dados de alta así (un correo desconocido falla el login a propósito). Entra con Google → **Admin** → registra los cargadores (ID 1..4, el mismo `setid` del cargador) y asígnalos a residentes.

### 9. Credencial MQTT del maestro

```bash
./scripts/mqtt-add-site.sh conjunto-piloto
cat mosquitto/certs/ca.crt
```

El script imprime broker, puerto, usuario y clave. En el panel del maestro (`http://pintuev.local`, en la WiFi del conjunto):

| Campo | Valor |
|---|---|
| Host | `5-75-12-34.sslip.io` (el nombre, no la IP: el certificado se valida contra él) |
| Puerto | `8883`, **TLS** marcado, "TLS inseguro" desmarcado |
| Sitio / Usuario | `conjunto-piloto` |
| Clave | la que imprimió el script |
| CA | pegar todo `ca.crt` (incluidas las líneas `BEGIN/END CERTIFICATE`) |

Al guardar, en **Admin → Actividad MQTT** debe aparecer `central/status: online` y luego `central/inventory`.

Debug del broker: `docker compose logs -f mosquitto` (muestra conexiones y rechazos por clave/ACL).

### 10. Backups y mantenimiento

```bash
crontab -e
# 15 3 * * * /opt/ev-brain/infra/prod/scripts/backup-db.sh >> /var/log/ev-backup.log 2>&1
```

- Los backups quedan en el mismo disco: activar además **Backups** del servidor en Hetzner (+20 % del precio) o copiar `infra/prod/backups/` fuera.
- Guardar fuera del servidor (gestor de contraseñas): `infra/prod/.env` y `infra/prod/mosquitto/certs/ca.key`. Sin la CA, cambiarla obliga a re-pegar `ca.crt` en todos los maestros.
- Actualizar a una nueva versión: `git push prod <rama>` y luego `./scripts/deploy.sh` en el servidor (rebuild; las migraciones corren solas al arrancar la API).
- Restaurar: `gunzip -c backups/X.sql.gz | docker compose exec -T postgres psql -U ev ev_brain`.

## Cambiar al dominio definitivo

1. DNS: registro `A` (y `AAAA`) de `app.tudominio.co` → IP del VPS.
2. `.env`: `APP_HOST=app.tudominio.co`.
3. `./scripts/gen-mqtt-certs.sh app.tudominio.co --renew-server` (misma CA: los maestros no necesitan nueva CA, solo cambiar el Host).
4. Google: agregar el nuevo origen y redirect. Wompi: nueva URL de eventos.
5. `docker compose up -d` y cambiar el Host en el panel de cada maestro.

## Limitaciones conocidas

- Login: solo Google (`AUTH_EMAIL_OTP_ENABLED=false` en `infra/prod/docker-compose.yml`: la ruta de códigos por correo no existe en producción). Para reactivarla en una emergencia, poner `"true"` y `docker compose up -d api`; el código sale en `docker compose logs api`.
- Alta de residentes por CLI (`pnpm provision`), no hay pantalla todavía.
- Un solo servidor: si el VPS cae, las cargas en curso siguen, pero no se pueden iniciar nuevas (la autorización la da el servidor) salvo que el maestro esté en modo local. Los `finished` pendientes quedan en el outbox (NVS) del maestro y se liquidan al volver.
