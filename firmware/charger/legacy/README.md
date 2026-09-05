# Firmware legacy del cargador (Arduino, preservado)

`cargador-basico.ino` es el sketch Arduino que corría en la ESP32 del
cargador antes de la migración a MicroPython. Se conserva tal cual, sin
editar, como referencia de calibración real (umbrales de voltaje CP, factor
del divisor resistivo 10k/3.3k, caída de diodo) y como prueba de que el
hardware (GPIO 34 lectura CP, GPIO 18 PWM, GPIO 22/23 relés) funciona.

`flash-backup/app0.bin` y `flash-backup/parttable.bin` son el volcado
completo de la partición de aplicación y la tabla de particiones, leídos
directamente de la ESP32 antes de reflashear MicroPython (`esptool
read-flash`). Sirven para reconstruir el binario exacto si algún día hace
falta, sin depender de que el `.ino` fuente siga disponible en otro lado.

Este firmware **no cumple el contrato del sistema**: no tiene ninguna
comunicación (ni WiFi, ni ESP-NOW, ni Bluetooth — confirmado con la
partición NVS virgen), autoriza carga por su cuenta sin esperar
autorización de la Central, y entrega corriente fija en 30 A. Ver
[`docs/12-firmware-cargador.md`](../../../docs/12-firmware-cargador.md)
para el contrato real y el firmware nuevo en `firmware/charger/`.
