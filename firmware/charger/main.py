"""Bootstrap de la ESP32 Cargador: cablea los adaptadores con ChargerApp
(app/charger.py) y corre las tareas asyncio. Único punto del firmware donde
se instancia hardware real. Ver docs/12-firmware-cargador.md.

Requiere /config.json en la raíz del filesystem del ESP32 (ver
config.example.json para el formato esperado). A diferencia de la central,
el cargador no se conecta al WiFi del conjunto ni habla MQTT -- solo
ESP-NOW hacia la central.
"""

import gc
import json
import time

import machine
import micropython
import asyncio

from adapters.cp_pilot import CpPilot
from adapters.espnow_radio import EspNowRadio
from adapters.file_storage import FileStorage
from adapters.rtc_clock import RtcClock
from app.charger import ChargerApp

CONFIG_PATH = "/config.json"

CHANNEL_SCAN_FIRST = 1
CHANNEL_SCAN_LAST = 13
CHANNEL_DWELL_MS = 2_200  # > BEACON_INTERVAL_MS de la central (2_000), ver docs/10

PILOT_TASK_INTERVAL_MS = 10  # read_voltage() ya bloquea ~2.5ms muestreando
HEARTBEAT_INTERVAL_MS = 2_000
TELEMETRY_INTERVAL_MS = 5_000
FAILSAFE_TASK_INTERVAL_MS = 1_000
WATCHDOG_INTERVAL_MS = 5_000
WATCHDOG_TIMEOUT_MS = 30_000


def load_config():
    with open(CONFIG_PATH) as f:
        return json.load(f)


def device_uid_from_chip():
    # bytes.ljust() no existe en este build de MicroPython (sí en CPython,
    # por eso los tests con stubs no lo detectaron) -- padding manual.
    raw = machine.unique_id()[:6]
    if len(raw) < 6:
        raw = raw + b"\x00" * (6 - len(raw))
    return raw


async def channel_scan_task(app, radio):
    channel = CHANNEL_SCAN_FIRST
    while True:
        if app.channel_locked:
            await asyncio.sleep_ms(500)
            continue
        radio.set_channel(channel)
        await asyncio.sleep_ms(CHANNEL_DWELL_MS)
        channel = channel + 1 if channel < CHANNEL_SCAN_LAST else CHANNEL_SCAN_FIRST


async def rx_task(app, radio):
    while True:
        for mac, raw_bytes in radio.poll():
            app.handle_frame(mac, raw_bytes, now_ms=time.ticks_ms())
        await asyncio.sleep_ms(20)


async def pilot_task(app):
    while True:
        app.pilot_tick(now_ms=time.ticks_ms())
        await asyncio.sleep_ms(PILOT_TASK_INTERVAL_MS)


async def heartbeat_task(app):
    while True:
        app.heartbeat_tick(now_ms=time.ticks_ms())
        gc.collect()
        await asyncio.sleep_ms(HEARTBEAT_INTERVAL_MS)


async def telemetry_task(app):
    while True:
        app.telemetry_tick(now_ms=time.ticks_ms())
        gc.collect()
        await asyncio.sleep_ms(TELEMETRY_INTERVAL_MS)


async def failsafe_task(app):
    while True:
        app.failsafe_tick(now_ms=time.ticks_ms())
        await asyncio.sleep_ms(FAILSAFE_TASK_INTERVAL_MS)


async def watchdog_task(wdt):
    while True:
        wdt.feed()
        await asyncio.sleep_ms(WATCHDOG_INTERVAL_MS)


async def main():
    micropython.alloc_emergency_exception_buf(100)
    config = load_config()

    radio = EspNowRadio()
    pilot = CpPilot()
    storage = FileStorage()
    clock = RtcClock()

    app = ChargerApp(
        site_key=bytes.fromhex(config["site_key_hex"]),
        site_id_hash=config["site_id_hash"],
        device_uid=device_uid_from_chip(),
        radio=radio,
        pilot=pilot,
        storage=storage,
        clock=clock,
    )

    wdt = machine.WDT(timeout=WATCHDOG_TIMEOUT_MS)

    await asyncio.gather(
        channel_scan_task(app, radio),
        rx_task(app, radio),
        pilot_task(app),
        heartbeat_task(app),
        telemetry_task(app),
        failsafe_task(app),
        watchdog_task(wdt),
    )


if __name__ == "__main__":
    asyncio.run(main())
