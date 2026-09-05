# Configurar o cambiar el WiFi de la ESP32 Central

## Advertencia importante: la ESP32 solo soporta 2.4 GHz

El chip de la ESP32 Central (ESP32-D0WD-V3, la variante "clásica", confirmada con `esptool flash_id`) **solo tiene radio de 2.4 GHz**. No puede ver ni conectarse a redes de 5 GHz — es una limitación física del chip, no algo que se pueda activar por software.

Muchos routers domésticos y de conjuntos residenciales transmiten **dos SSID separados** para la misma red: uno de 2.4 GHz y otro de 5 GHz, a veces distinguibles solo por un sufijo (`_2.4`, `_5G`, `-2.4GHz`, etc.), a veces con nombres completamente distintos. **Siempre hay que usar el de 2.4 GHz.**

Si no estás seguro de cuál es, la ESP32 puede decírtelo escaneando las redes que efectivamente ve (ver más abajo) — si tu red no aparece en el escaneo, casi seguro que le diste el SSID de la banda de 5 GHz.

## Dónde vive la configuración

Toda la configuración de red (y del sitio) vive en un único archivo, `/config.json`, en la raíz del sistema de archivos interno de la ESP32 — **no** en el código fuente. Cambiar de red nunca requiere reflashear ni tocar `main.py`, solo reemplazar este archivo.

Formato completo en [`firmware/central/config.example.json`](../firmware/central/config.example.json). Los campos relevantes para WiFi:

```json
{
  "wifi_ssid": "nombre-de-tu-red-2.4GHz",
  "wifi_password": "clave-de-tu-red"
}
```

El `config.json` real (con las credenciales reales) **no se sube a git** — está en `.gitignore` a propósito, porque contiene secretos (clave WiFi, credenciales MQTT, clave de sitio).

## Paso a paso para cambiar de red

Con la ESP32 conectada por USB (confirmá el puerto con `ls /dev/cu.*` en Mac):

### 1. (Opcional pero recomendado) Confirmar qué redes ve la ESP32

```bash
mpremote connect /dev/cu.usbserial-XXXX exec "
import network
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
for net in wlan.scan():
    print(net[0].decode('utf-8', 'ignore'), 'canal=', net[2], 'rssi=', net[3])
"
```

Si la red que querés usar no aparece en la lista, es la de 5 GHz — buscá la de 2.4 GHz (normalmente el mismo nombre con otro sufijo, o sin sufijo).

### 2. Editar `firmware/central/config.json` en tu máquina

Cambiar `wifi_ssid` y `wifi_password` por los de la red nueva. Si el archivo no existe todavía, copiá `config.example.json` como punto de partida.

### 3. Copiar el archivo actualizado a la ESP32

```bash
cd firmware/central
mpremote connect /dev/cu.usbserial-XXXX fs cp config.json :config.json
```

Esto sobreescribe el `config.json` anterior en la placa. No hace falta borrar nada más.

### 4. Verificar que conecta

```bash
mpremote connect /dev/cu.usbserial-XXXX exec "
import main
config = main.load_config()
wlan = main.connect_wifi(config['wifi_ssid'], config['wifi_password'])
print('conectado:', wlan.isconnected(), wlan.ifconfig())
"
```

Si imprime `conectado: True` con una IP real, ya está. `ifconfig()` devuelve `(ip, máscara, gateway, dns)` — la IP debe pertenecer al rango de tu router.

### 5. Reiniciar para que arranque con la config nueva

```bash
mpremote connect /dev/cu.usbserial-XXXX reset
```

En el arranque normal (no interactivo), `main.py` se ejecuta solo y usa el `config.json` que quedó copiado.

## Errores comunes

| Síntoma | Causa probable |
|---|---|
| La red no aparece en el escaneo | Es de 5 GHz, o está fuera de alcance. Buscá la variante 2.4 GHz. |
| `RuntimeError: no se pudo conectar al WiFi del conjunto` (timeout) | SSID mal escrito, clave incorrecta, o router con filtrado MAC que no incluye la ESP32. |
| Conecta pero sin Internet real | Revisar el gateway/DNS en `ifconfig()` — si el router exige portal cautivo (redes de hoteles/edificios), la ESP32 no puede pasarlo sola. |
| `main.py` se cae después de conectar el WiFi | Normal si todavía no hay broker MQTT configurado (`mqtt_host` en `config.json`) — el WiFi ya funcionó, falta la parte de MQTT. |
