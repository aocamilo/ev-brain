"""Puerto del enlace hacia el servidor. Ver docs/20-protocolo-mqtt.md."""


class UplinkPort:
    def connect(self):
        raise NotImplementedError

    def is_connected(self):
        raise NotImplementedError

    def publish(self, topic, payload, qos=0, retain=False):
        raise NotImplementedError

    def subscribe(self, topic, callback):
        raise NotImplementedError

    def poll(self):
        """Procesa mensajes entrantes pendientes; invoca los callbacks suscritos."""
        raise NotImplementedError
