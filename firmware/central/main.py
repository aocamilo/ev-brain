"""Bootstrap de la ESP32 Central: conecta WiFi, cablea los adaptadores con
Central (app/orchestrator.py) y corre las tareas asyncio descritas en
docs/11-firmware-central.md. Único punto del firmware donde se instancia
hardware real.

Requiere /config.json en la raíz del filesystem del ESP32 (ver
config.example.json en este mismo directorio para el formato esperado).
"""

import gc
import json
import time

import machine
import micropython
import network
import asyncio

from adapters.espnow_downlink import EspNowDownlink
from adapters.mqtt_uplink import MqttUplink
from adapters.nvs_storage import FileStorage
from adapters.rtc_clock import RtcClock
from app.orchestrator import Central
from core.budget import BudgetCalculator

CONFIG_PATH = "/config.json"
BEACON_INTERVAL_MS = 2_000
TELEMETRY_INTERVAL_MS = 5_000
REBALANCE_INTERVAL_MS = 200
UPLINK_POLL_INTERVAL_MS = 100
WATCHDOG_INTERVAL_MS = 5_000
WATCHDOG_TIMEOUT_MS = 30_000
WIFI_CONNECT_TIMEOUT_MS = 15_000


def load_config():
    with open(CONFIG_PATH) as f:
        return json.load(f)


def connect_wifi(ssid, password, timeout_ms=WIFI_CONNECT_TIMEOUT_MS):
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    if not wlan.isconnected():
        wlan.connect(ssid, password)
        start_ms = time.ticks_ms()
        while not wlan.isconnected():
            if time.ticks_diff(time.ticks_ms(), start_ms) > timeout_ms:
                raise RuntimeError("no se pudo conectar al WiFi del conjunto")
            time.sleep_ms(200)
    return wlan


async def beacon_task(central, channel):
    while True:
        central.beacon_tick(channel=channel, now_ms=time.ticks_ms())
        await asyncio.sleep_ms(BEACON_INTERVAL_MS)


async def rx_task(central, downlink):
    while True:
        for mac, raw_bytes in downlink.poll():
            central.handle_frame(mac, raw_bytes, now_ms=time.ticks_ms())
        await asyncio.sleep_ms(20)


async def rebalance_task(central):
    while True:
        central.tick_rebalance(now_ms=time.ticks_ms())
        gc.collect()
        await asyncio.sleep_ms(REBALANCE_INTERVAL_MS)


async def telemetry_task(central):
    while True:
        await asyncio.sleep_ms(TELEMETRY_INTERVAL_MS)
        central.telemetry_tick(now_ms=time.ticks_ms())
        gc.collect()


async def uplink_task(uplink):
    while True:
        uplink.poll()
        gc.collect()
        await asyncio.sleep_ms(UPLINK_POLL_INTERVAL_MS)


async def watchdog_task(wdt):
    while True:
        wdt.feed()
        await asyncio.sleep_ms(WATCHDOG_INTERVAL_MS)


def _on_config(central, budget, msg):
    data = json.loads(msg)
    budget.update_config(
        configured_max_current_ma=data.get("max_site_current_ma"),
        safety_factor=data.get("safety_factor"),
        static_fallback_current_ma=data.get("static_fallback_current_ma"),
    )


def _on_auth_response(central, msg):
    data = json.loads(msg)
    central.on_auth_response(
        charger_id=data["charger_id"],
        authorized=data["authorized"],
        max_current_ma=data.get("max_current_ma", 0),
        quota_wh=data.get("quota_wh", 0),
        now_ms=time.ticks_ms(),
    )


def _on_stop_command(central, msg):
    data = json.loads(msg)
    central.on_stop_command(charger_id=data["charger_id"], reason_code=1)


async def main():
    micropython.alloc_emergency_exception_buf(100)
    config = load_config()

    wlan = connect_wifi(config["wifi_ssid"], config["wifi_password"])
    channel = wlan.config("channel")

    storage = FileStorage()
    clock = RtcClock()

    downlink = EspNowDownlink()
    # NO downlink.set_channel(channel) acá: con la interfaz STA ya
    # conectada a un punto de acceso, wlan.config(channel=...) revienta con
    # "RuntimeError: Wifi Unknown Error 0xffffffff" -- forzar el canal de
    # una conexión activa no es una operación válida (encontrado en
    # hardware real). ESP-NOW ya sigue automáticamente el canal de la
    # conexión STA una vez asociada; `channel` solo hace falta para
    # anunciarlo en el BEACON, no para fijarlo.

    budget = BudgetCalculator(
        configured_max_current_ma=config["configured_max_current_ma"],
        site_capacity_ma=config["site_capacity_ma"],
        safety_factor=config["safety_factor"],
        static_fallback_current_ma=config["static_fallback_current_ma"],
    )

    site_id = config["site_id"]
    status_topic = "sites/{}/central/status".format(site_id)

    uplink = MqttUplink(
        client_id=site_id,
        server=config["mqtt_host"],
        port=config["mqtt_port"],
        user=config["mqtt_user"],
        password=config["mqtt_password"],
        ssl_params={"server_hostname": config["mqtt_host"]} if config.get("mqtt_tls") else None,
        lwt_topic=status_topic,
        lwt_payload=json.dumps({"state": "offline"}),
    )

    central = Central(
        site_id=site_id,
        site_key=bytes.fromhex(config["site_key_hex"]),
        site_id_hash=config["site_id_hash"],
        downlink=downlink,
        uplink=uplink,
        storage=storage,
        clock=clock,
        budget_calculator=budget,
    )

    uplink.connect()
    uplink.publish(status_topic, json.dumps({"state": "online"}), qos=1, retain=True)
    uplink.subscribe(
        "sites/{}/central/config".format(site_id),
        lambda topic, msg: _on_config(central, budget, msg),
    )
    uplink.subscribe(
        "sites/{}/server/auth/response".format(site_id),
        lambda topic, msg: _on_auth_response(central, msg),
    )
    uplink.subscribe(
        "sites/{}/server/commands/stop".format(site_id),
        lambda topic, msg: _on_stop_command(central, msg),
    )

    wdt = machine.WDT(timeout=WATCHDOG_TIMEOUT_MS)

    await asyncio.gather(
        beacon_task(central, channel),
        rx_task(central, downlink),
        rebalance_task(central),
        telemetry_task(central),
        uplink_task(uplink),
        watchdog_task(wdt),
    )


if __name__ == "__main__":
    asyncio.run(main())
