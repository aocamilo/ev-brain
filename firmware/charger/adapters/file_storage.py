"""Almacenamiento persistente sobre el sistema de archivos interno del ESP32.
Mismo patrón que firmware/central/adapters/nvs_storage.py: filesystem
interno (littlefs) en vez de la partición NVS de ESP-IDF -- persiste
`charger_id` y `seq` entre reinicios (docs/12-firmware-cargador.md).
"""

import json

from ports.storage import StoragePort


class FileStorage(StoragePort):
    def __init__(self, path="/state.json"):
        self._path = path
        self._data = self._load()

    def get(self, key, default=None):
        return self._data.get(key, default)

    def set(self, key, value):
        self._data[key] = value
        self._flush()

    def _load(self):
        try:
            with open(self._path) as f:
                return json.load(f)
        except OSError:
            return {}
        except ValueError:
            return {}

    def _flush(self):
        with open(self._path, "w") as f:
            json.dump(self._data, f)
