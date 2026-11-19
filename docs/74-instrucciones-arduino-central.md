# Instrucciones para tu firmware Arduino: conectar la Central al servidor

Este doc es para ti, para conectar tu código Arduino de la ESP32 Central a mi servidor local y hacer pruebas juntos. No necesitas mi firmware ni tocar nada de este repo — solo agregar un cliente MQTT a tu código que hable el protocolo de abajo.

## 1. Qué necesitas de mí antes de empezar

Pídeme estos dos datos (cambian según en qué red estemos):

- **IP de mi servidor** (ejemplo: `192.168.40.13`)
- Confirmar que tu ESP32 y mi máquina están en la **misma red WiFi** — es requisito, no hay forma de conectarse si no

Con eso, los datos fijos de conexión son:

```
Host:     <IP que te paso>
Puerto:   1883
Usuario:  central-<lo que quieras, ej. tu nombre>
Password: anon
```

(Es autenticación de mentira — el broker en este entorno de pruebas acepta cualquier usuario/password, no valida nada todavía. Solo tienes que mandar algo, no puede ir vacío en la mayoría de librerías.)

## 2. Librerías que necesitas

- **`PubSubClient`** (Nick O'Leary) — cliente MQTT para Arduino/ESP32.
- **`ArduinoJson`** — para armar y parsear los mensajes JSON.

Ambas se instalan desde el Library Manager del IDE de Arduino.

## 3. Conexión al broker

```cpp
#include <WiFi.h>
#include <PubSubClient.h>

const char* mqtt_host = "192.168.40.13";   // la IP que te pase
const int   mqtt_port = 1883;
const char* mqtt_user = "central-test";
const char* mqtt_pass = "anon";
const char* client_id = "central-arduino-1"; // único, el que quieras

WiFiClient espClient;
PubSubClient mqtt(espClient);

void connectMqtt() {
  while (!mqtt.connected()) {
    // el último parámetro true = retained, para el Last Will
    bool ok = mqtt.connect(
      client_id, mqtt_user, mqtt_pass,
      "sites/test-site/central/status",  // topic del LWT
      1,                                  // QoS del LWT
      true,                               // retained del LWT
      "{\"state\":\"offline\"}"           // payload del LWT
    );
    if (ok) {
      mqtt.publish("sites/test-site/central/status",
                    "{\"state\":\"online\",\"fw_version\":\"1.0.0\",\"uptime_s\":0}",
                    true); // retained
      mqtt.subscribe("sites/test-site/central/config");
      mqtt.subscribe("sites/test-site/server/auth/response");
      mqtt.subscribe("sites/test-site/server/commands/stop");
    } else {
      delay(2000); // reintentar
    }
  }
}
```

**El `client_id` de cada uno debe ser distinto** si probamos varias centrales a la vez contra el mismo broker, o se van a desconectar entre sí.

## 4. `{site_id}` fijo para las pruebas

Todos los tópicos empiezan con `sites/test-site/...` — `test-site` es el sitio que tengo sembrado en mi base de datos local. No cambia mientras probemos contra mi servidor local.

## 5. Qué debes ENVIARME (publicar) desde tu código

### a) Al conectar (ya está en el snippet de arriba)
`sites/test-site/central/status` → `{"state":"online","fw_version":"1.0.0","uptime_s":0}`

### b) Cuando quieras pedir autorización para que un cargador arranque a cargar

```cpp
void requestAuth(int chargerId) {
  StaticJsonDocument<128> doc;
  doc["charger_id"] = chargerId;
  doc["requested_at"] = "2026-09-07T10:15:00Z"; // hora actual en ISO 8601

  char buf[128];
  serializeJson(doc, buf);
  mqtt.publish("sites/test-site/server/auth/request", buf);
}
```

### c) Cuando una sesión de carga termina

```cpp
void publishSessionFinished(int chargerId, int totalEnergyWh, const char* reason) {
  StaticJsonDocument<128> doc;
  doc["charger_id"] = chargerId;
  doc["event"] = "finished";
  doc["total_energy_wh"] = totalEnergyWh;
  doc["reason"] = reason; // "user_stopped", "admin_stop", etc.

  char buf[128];
  serializeJson(doc, buf);
  mqtt.publish("sites/test-site/central/sessions/events", buf);
}
```

### d) Telemetría (opcional al inicio)

`sites/test-site/central/telemetry/batch` cada 5 s — este es el único que **no es JSON**, es binario (por límites de memoria en la ESP32 real). Si al principio solo vamos a probar autorización y config, **puedes saltarte esto** — no bloquea el resto de las pruebas. Cuando lo necesitemos te paso el formato exacto del bytearray.

## 6. Qué vas a RECIBIR (suscripciones) — cómo reaccionar

Registra un callback antes de conectar:

```cpp
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  deserializeJson(doc, payload, length);

  String t = String(topic);

  if (t == "sites/test-site/central/config") {
    // config del sitio, llega apenas te suscribes (retained)
    long maxSiteCurrentMa = doc["max_site_current_ma"];
    float safetyFactor = doc["safety_factor"];
    // guardar/aplicar en tu lógica
  }

  else if (t == "sites/test-site/server/auth/response") {
    int chargerId = doc["charger_id"];
    bool authorized = doc["authorized"];
    if (authorized) {
      long maxCurrentMa = doc["max_current_ma"];
      long quotaWh = doc["quota_wh"];
      // dar luz verde a ese cargador
    } else {
      const char* reason = doc["reason"]; // "insufficient_balance", etc.
      // denegar
    }
  }

  else if (t == "sites/test-site/server/commands/stop") {
    int chargerId = doc["charger_id"];
    const char* reason = doc["reason"];
    // cortar ese cargador
  }
}

// en setup():
mqtt.setServer(mqtt_host, mqtt_port);
mqtt.setCallback(onMqttMessage);
```

Y en el `loop()` principal, no olvides:

```cpp
if (!mqtt.connected()) connectMqtt();
mqtt.loop();
```

## 7. Resumen de mensajes que te voy a mandar yo

| Tópico | Cuándo te llega | Payload |
|---|---|---|
| `sites/test-site/central/config` | al suscribirte (retained) | `{"max_site_current_ma":120000,"safety_factor":0.9,"static_fallback_current_ma":60000,"tariff_per_kwh":900}` |
| `sites/test-site/server/auth/response` | después de tu `auth/request` | `{"charger_id":12,"authorized":true,"max_current_ma":16000,"quota_wh":5000}` |
| `sites/test-site/server/commands/stop` | si yo/el sistema corta remotamente un cargador | `{"charger_id":12,"reason":"admin_stop"}` |

## 8. Cómo probamos

1. Me confirmas tu IP y yo te confirmo la mía, y que estamos en la misma red.
2. Prendes tu ESP32, debería conectar y yo veré en mis logs `New client connected ... as central-arduino-1`.
3. Yo disparo una autorización desde mi lado (API o PWA) y tú deberías recibir `auth/response` en tu callback.
4. Si algo no llega, yo puedo ver en tiempo real todo lo que publiques con un comando mío (`mosquitto_sub`), así que avísame el `charger_id` que estás probando y reviso del lado del servidor.

Cualquier duda con el formato de algún mensaje, me preguntas antes de improvisar algo distinto — el backend espera exactamente estos campos y estos nombres (snake_case, no camelCase).
