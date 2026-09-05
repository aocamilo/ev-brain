"""Puerto del bus local hacia la Central. Ver docs/10-protocolo-espnow.md.

A diferencia del DownlinkPort de la central (que habla con hasta 60
cargadores), el cargador solo tiene un peer posible: la Central. `add_peer`
la registra una vez que se aprende su MAC del primer BEACON válido.
"""


class RadioPort:
    def set_channel(self, channel):
        raise NotImplementedError

    def add_peer(self, mac):
        raise NotImplementedError

    def send(self, frame_bytes):
        raise NotImplementedError

    def poll(self):
        """Devuelve una lista de (mac, frame_bytes) recibidos desde el último poll."""
        raise NotImplementedError
