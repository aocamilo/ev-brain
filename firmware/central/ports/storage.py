"""Puerto de almacenamiento persistente (sobrevive reinicios). Ver docs/11-firmware-central.md."""


class StoragePort:
    def get(self, key, default=None):
        raise NotImplementedError

    def set(self, key, value):
        raise NotImplementedError
