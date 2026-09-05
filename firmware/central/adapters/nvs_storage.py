"""Almacenamiento persistente sobre el sistema de archivos interno del ESP32.

Se usa el filesystem interno (littlefs) en vez de la partición NVS de ESP-IDF:
es igualmente persistente entre reinicios, más simple de usar desde MicroPython
para datos estructurados (registro de cargadores, contadores seq), y funciona
igual en cualquier puerto de MicroPython, no solo ESP32. Ver docs/11-firmware-central.md.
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
