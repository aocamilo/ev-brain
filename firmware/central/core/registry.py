"""Tabla de cargadores conocidos por la central.

Almacenamiento en arrays binarios de tamaño fijo (no dict/lista dinámica) para
mantenerse dentro del presupuesto de memoria de una ESP32-WROOM sin PSRAM con
hasta MAX_CHARGERS nodos activos. Ver docs/11-firmware-central.md.
"""

from array import array

MAX_CHARGERS = 60
EMPTY_SLOT = 0  # charger_id 0 está reservado para la central, nunca es un cargador real


class RegistryFullError(Exception):
    pass


class ChargerRecord:
    def __init__(self, charger_id, last_seen_ms, measured_current_ma):
        self.charger_id = charger_id
        self.last_seen_ms = last_seen_ms
        self.measured_current_ma = measured_current_ma


class Registry:
    def __init__(self):
        # array(...) * int (repetición) no está soportado en MicroPython
        # aunque sí en CPython — construir la lista primero, sí es portable.
        self._charger_ids = array("H", [EMPTY_SLOT] * MAX_CHARGERS)
        self._last_seen_ms = array("I", [0] * MAX_CHARGERS)
        self._measured_current_ma = array("H", [0] * MAX_CHARGERS)

    def contains(self, charger_id):
        if charger_id == EMPTY_SLOT:
            return False
        return self._find_slot(charger_id) is not None

    def add(self, charger_id):
        if charger_id == EMPTY_SLOT:
            raise ValueError("charger_id 0 está reservado, no es un cargador válido")
        if self.contains(charger_id):
            return
        slot = self._find_slot(EMPTY_SLOT)
        if slot is None:
            raise RegistryFullError(
                f"no hay cupo para el cargador {charger_id}: ya hay {MAX_CHARGERS} registrados"
            )
        self._charger_ids[slot] = charger_id
        self._last_seen_ms[slot] = 0
        self._measured_current_ma[slot] = 0

    def remove(self, charger_id):
        slot = self._find_slot(charger_id)
        if slot is not None:
            self._charger_ids[slot] = EMPTY_SLOT

    def get(self, charger_id):
        slot = self._find_slot(charger_id)
        if slot is None:
            return None
        return ChargerRecord(
            charger_id=charger_id,
            last_seen_ms=self._last_seen_ms[slot],
            measured_current_ma=self._measured_current_ma[slot],
        )

    def update_heartbeat(self, charger_id, now_ms, measured_current_ma):
        slot = self._find_slot(charger_id)
        if slot is None:
            raise KeyError(f"cargador {charger_id} no está registrado")
        self._last_seen_ms[slot] = now_ms
        self._measured_current_ma[slot] = measured_current_ma

    def active_ids(self):
        return sorted(
            self._charger_ids[i]
            for i in range(MAX_CHARGERS)
            if self._charger_ids[i] != EMPTY_SLOT
        )

    def _find_slot(self, charger_id):
        for i in range(MAX_CHARGERS):
            if self._charger_ids[i] == charger_id:
                return i
        return None
