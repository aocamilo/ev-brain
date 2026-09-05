PORT ?= /dev/cu.usbserial-0001
VENV := .venv/bin
MPREMOTE := mpremote connect $(PORT)

.PHONY: test test-watch deploy repl clean flash-micropython venv

venv:
	python3 -m venv .venv
	$(VENV)/pip install -q --upgrade pip
	$(VENV)/pip install -q -e ".[dev]"

test: venv
	$(VENV)/pytest -q

test-watch: venv
	$(VENV)/pytest -q -f

# Copia todo el dominio/protocolo/adaptadores/app al ESP32. Requiere MicroPython ya flasheado.
# proto/ vive en firmware/common/, compartido con firmware/charger/.
deploy:
	$(MPREMOTE) fs cp -r core :core
	$(MPREMOTE) fs cp -r ports :ports
	$(MPREMOTE) fs cp -r ../common/proto :proto
	$(MPREMOTE) fs cp -r adapters :adapters
	$(MPREMOTE) fs cp -r app :app
	$(MPREMOTE) fs cp -r lib :lib
	$(MPREMOTE) fs cp main.py :main.py

repl:
	$(MPREMOTE) repl

# Corre el simulador de flota en el host (sin hardware) contra la Central real.
# Ver firmware/simulator/host_simulator.py.
simulate: venv
	$(VENV)/python3 ../simulator/host_simulator.py

MICROPYTHON_URL := https://micropython.org/resources/firmware/ESP32_GENERIC-20260406-v1.28.0.bin

# Reflashea MicroPython desde cero (borra todo el contenido previo del ESP32).
flash-micropython:
	curl -sSL -o /tmp/ESP32_GENERIC.bin "$(MICROPYTHON_URL)"
	esptool --port $(PORT) erase_flash
	esptool --port $(PORT) --baud 460800 write_flash 0x1000 /tmp/ESP32_GENERIC.bin

clean:
	rm -rf .venv .pytest_cache **/__pycache__
