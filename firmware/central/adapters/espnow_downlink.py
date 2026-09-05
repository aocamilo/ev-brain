"""Adaptador ESP-NOW: pool LRU de 19 peers unicast + 1 peer permanente de
broadcast, beacon por broadcast, envío/recepción.

El límite real de ESP-IDF es 20 peers en total (no 20 unicast + broadcast
aparte): con hasta 60 cargadores, se mantiene un pool LRU de 19 que expulsa
al usado menos recientemente cuando hace falta espacio, dejando el slot
restante para el peer de broadcast, que se registra una sola vez y de forma
permanente. Ver docs/10-protocolo-espnow.md y docs/adr/0001-espnow-vs-softap.md.
"""

import network
import espnow

from ports.downlink import DownlinkPort

MAX_PEERS = 19
BROADCAST_MAC = b"\xff\xff\xff\xff\xff\xff"


class EspNowDownlink(DownlinkPort):
    def __init__(self):
        self._wlan = network.WLAN(network.STA_IF)
        # ESP-NOW exige la interfaz activa (aunque no conectada a un AP), o
        # falla en tiempo de envío con ESP_ERR_ESPNOW_IF. No depender de que
        # main.py ya la haya activado al conectar el WiFi del conjunto.
        self._wlan.active(True)
        self._esp = espnow.ESPNow()
        self._esp.active(True)
        self._mac_by_charger_id = {}
        self._lru_order = []  # charger_ids con peer registrado, más reciente al final
        # A diferencia de la API cruda de ESP-NOW, el módulo espnow de
        # MicroPython exige que incluso la MAC de broadcast esté registrada
        # como peer antes de poder enviarle -- sin esto, el primer BEACON
        # (el primer broadcast() de toda la ejecución) revienta con
        # OSError(ESP_ERR_ESPNOW_NOT_FOUND) y tumba la tarea que lo emite.
        self._esp.add_peer(BROADCAST_MAC)

    def register_charger_mac(self, charger_id, mac):
        self._mac_by_charger_id[charger_id] = mac

    def send(self, charger_id, frame_bytes):
        mac = self._mac_by_charger_id.get(charger_id)
        if mac is None:
            # Ningún JOIN registró este charger_id todavía (por ejemplo, el
            # servidor autorizó o mandó STOP a un cargador que aún no existe
            # para la central). Mismo criterio que el OSError de más abajo:
            # un envío que no puede completarse es operación normal, no una
            # condición excepcional — antes de este fix, un KeyError sin
            # capturar acá colgaba la tarea asyncio que lo procesaba.
            return False
        self._ensure_peer(charger_id, mac)
        try:
            return self._esp.send(mac, frame_bytes, True)
        except OSError:
            # El peer no respondió a nivel de radio (fuera de rango,
            # apagado): operación normal, no una condición excepcional. Los
            # reintentos de nivel de aplicación (core/rebalance.py) ya
            # asumen que un envío puede no llegar.
            return False

    def broadcast(self, frame_bytes):
        return self._esp.send(BROADCAST_MAC, frame_bytes, False)

    def poll(self):
        received = []
        while True:
            item = self._esp.recv(0)
            if item is None:
                break
            mac, msg = item
            if msg is None:
                break
            received.append((mac, msg))
        return received

    def set_channel(self, channel):
        self._wlan.config(channel=channel)

    def _ensure_peer(self, charger_id, mac):
        if charger_id in self._lru_order:
            self._lru_order.remove(charger_id)
            self._lru_order.append(charger_id)
            return
        if len(self._lru_order) >= MAX_PEERS:
            evicted_id = self._lru_order.pop(0)
            self._esp.del_peer(self._mac_by_charger_id[evicted_id])
        self._esp.add_peer(mac)
        self._lru_order.append(charger_id)
