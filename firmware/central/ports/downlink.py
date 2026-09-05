"""Puerto del bus local hacia cargadores y sub estación. Ver docs/10-protocolo-espnow.md."""


class DownlinkPort:
    def register_charger_mac(self, charger_id, mac):
        raise NotImplementedError

    def send(self, charger_id, frame_bytes):
        raise NotImplementedError

    def broadcast(self, frame_bytes):
        raise NotImplementedError

    def poll(self):
        """Devuelve una lista de (mac, frame_bytes) recibidos desde el último poll."""
        raise NotImplementedError

    def set_channel(self, channel):
        raise NotImplementedError
