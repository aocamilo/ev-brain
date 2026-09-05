"""Adaptador ESP-NOW real hacia la Central. Ver docs/10-protocolo-espnow.md.

A diferencia de adapters/espnow_downlink.py de la central (pool LRU de 19
peers), el cargador solo tiene un peer posible: la Central. No hace falta
LRU ni un peer de broadcast permanente -- el cargador nunca transmite a
broadcast, solo escucha el BEACON (que no requiere peer registrado para
recibirse, solo para enviarse).

La interfaz STA se activa pero nunca se conecta a un punto de acceso: el
cargador no está en la red WiFi del conjunto, solo usa el radio para
ESP-NOW. Por eso, a diferencia de la central (docs/10, hallazgo de
hardware real), `wlan.config(channel=...)` sí funciona aquí: no hay una
asociación STA activa que lo bloquee.
"""

import espnow
import network

from ports.radio import RadioPort


class EspNowRadio(RadioPort):
    def __init__(self):
        self._wlan = network.WLAN(network.STA_IF)
        self._wlan.active(True)
        self._esp = espnow.ESPNow()
        self._esp.active(True)
        self._peer_mac = None

    def set_channel(self, channel):
        self._wlan.config(channel=channel)

    def add_peer(self, mac):
        if self._peer_mac == mac:
            return
        if self._peer_mac is not None:
            self._esp.del_peer(self._peer_mac)
        self._esp.add_peer(mac)
        self._peer_mac = mac

    def send(self, frame_bytes):
        if self._peer_mac is None:
            return False
        try:
            return self._esp.send(self._peer_mac, frame_bytes, True)
        except OSError:
            # El peer no respondió a nivel de radio: operación normal, no
            # una condición excepcional (mismo criterio que
            # firmware/central/adapters/espnow_downlink.py).
            return False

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
