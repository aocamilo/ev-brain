"""Adaptador MQTT sobre umqtt.robust: TLS, LWT, y resuscripción automática tras
reconexión. Ver docs/20-protocolo-mqtt.md.

Depende de `lib/umqtt/` (vendorizado desde micropython-lib, ver Makefile
`deploy`) y de sockets/TLS reales de MicroPython — no es importable en CPython,
se valida en hardware con un broker real (ver docs/80-plan-de-pruebas.md).
"""

from umqtt.robust import MQTTClient

from ports.uplink import UplinkPort


class _ResubscribingClient(MQTTClient):
    """Extiende umqtt.robust para resuscribir automáticamente tras cualquier
    reconexión interna (no solo la conexión inicial)."""

    def __init__(self, *args, on_reconnect=None, **kwargs):
        super().__init__(*args, **kwargs)
        self._on_reconnect = on_reconnect

    def reconnect(self):
        result = super().reconnect()
        if self._on_reconnect is not None:
            self._on_reconnect()
        return result


class MqttUplink(UplinkPort):
    def __init__(
        self,
        client_id,
        server,
        port,
        user,
        password,
        keepalive=60,
        ssl_params=None,
        lwt_topic=None,
        lwt_payload=None,
    ):
        self._subscriptions = {}
        self._connected = False
        self._client = _ResubscribingClient(
            client_id,
            server,
            port=port,
            user=user,
            password=password,
            keepalive=keepalive,
            ssl=ssl_params is not None,
            ssl_params=ssl_params or {},
            on_reconnect=self._resubscribe_all,
        )
        if lwt_topic is not None:
            self._client.set_last_will(lwt_topic, lwt_payload, retain=True, qos=1)
        self._client.set_callback(self._dispatch)

    def connect(self):
        self._client.connect()
        self._connected = True
        self._resubscribe_all()

    def is_connected(self):
        return self._connected

    def publish(self, topic, payload, qos=0, retain=False):
        self._client.publish(topic, payload, retain=retain, qos=qos)

    def subscribe(self, topic, callback):
        self._subscriptions[topic] = callback
        if self._connected:
            self._client.subscribe(topic)

    def poll(self):
        self._client.check_msg()

    def _resubscribe_all(self):
        for topic in self._subscriptions:
            self._client.subscribe(topic)

    def _dispatch(self, topic, msg):
        topic_str = topic.decode() if isinstance(topic, bytes) else topic
        callback = self._subscriptions.get(topic_str)
        if callback is not None:
            callback(topic_str, msg)
