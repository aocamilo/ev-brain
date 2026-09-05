from adapters.espnow_downlink import BROADCAST_MAC, MAX_PEERS, EspNowDownlink


def mac_for(charger_id):
    return bytes([0xAA, 0xBB, 0xCC, 0xDD, 0xEE, charger_id])


def test_activates_the_wlan_interface_on_construction():
    # ESP-NOW exige la interfaz WiFi activa (aunque no conectada a un AP) o
    # falla en tiempo real con ESP_ERR_ESPNOW_IF. El adaptador no debe
    # depender de que algo externo (como main.py conectando el WiFi del
    # conjunto) la haya activado antes por casualidad.
    downlink = EspNowDownlink()

    assert downlink._wlan.active() is True


def test_send_registers_the_peer_before_sending():
    downlink = EspNowDownlink()
    downlink.register_charger_mac(charger_id=2, mac=mac_for(2))

    downlink.send(charger_id=2, frame_bytes=b"hello")

    assert mac_for(2) in downlink._esp._peers


def test_sending_to_unknown_charger_id_returns_false_instead_of_raising():
    # Antes lanzaba KeyError. Con un servidor real del otro lado del uplink,
    # nada impide que llegue un auth/response o un STOP para un charger_id
    # que nunca hizo JOIN (por ejemplo, durante pruebas sin un cargador
    # físico conectado). Antes de este fix, eso colgaba la tarea asyncio que
    # lo procesaba y provocaba un reinicio por watchdog a los 30s. Mismo
    # criterio que el manejo de OSError más abajo: un envío que no puede
    # completarse es operación normal, no una condición excepcional.
    downlink = EspNowDownlink()

    result = downlink.send(charger_id=999, frame_bytes=b"hello")

    assert result is False


def test_pool_holds_up_to_max_peers_without_eviction():
    downlink = EspNowDownlink()
    for cid in range(1, MAX_PEERS + 1):
        downlink.register_charger_mac(cid, mac_for(cid))
        downlink.send(cid, b"x")

    assert len(downlink._esp._peers) == MAX_PEERS + 1  # + el broadcast permanente
    assert mac_for(1) in downlink._esp._peers  # el primero no debió ser expulsado aún


def test_exceeding_max_peers_evicts_the_least_recently_used():
    downlink = EspNowDownlink()
    for cid in range(1, MAX_PEERS + 1):
        downlink.register_charger_mac(cid, mac_for(cid))
        downlink.send(cid, b"x")

    # un cargador nuevo, el 20°, debe expulsar al usado hace más tiempo (charger 1)
    downlink.register_charger_mac(MAX_PEERS + 1, mac_for(MAX_PEERS + 1))
    downlink.send(MAX_PEERS + 1, b"x")

    assert len(downlink._esp._peers) == MAX_PEERS + 1  # + el broadcast permanente
    assert mac_for(1) not in downlink._esp._peers
    assert mac_for(MAX_PEERS + 1) in downlink._esp._peers


def test_resending_to_a_pooled_charger_refreshes_its_recency():
    downlink = EspNowDownlink()
    for cid in range(1, MAX_PEERS + 1):
        downlink.register_charger_mac(cid, mac_for(cid))
        downlink.send(cid, b"x")

    downlink.send(charger_id=1, frame_bytes=b"x")  # refresca a charger 1 como reciente

    # ahora el próximo en expulsarse debería ser charger 2, no charger 1
    downlink.register_charger_mac(MAX_PEERS + 1, mac_for(MAX_PEERS + 1))
    downlink.send(MAX_PEERS + 1, b"x")

    assert mac_for(1) in downlink._esp._peers
    assert mac_for(2) not in downlink._esp._peers


def test_broadcast_does_not_consume_a_unicast_peer_pool_slot():
    downlink = EspNowDownlink()

    downlink.broadcast(b"beacon")

    assert len(downlink._lru_order) == 0


def test_registers_the_broadcast_peer_on_construction():
    # Encontrado en hardware real: a diferencia de la API cruda de ESP-NOW,
    # el módulo espnow de MicroPython exige que incluso la MAC de broadcast
    # esté registrada como peer antes de poder enviarle -- si no, send()
    # lanza OSError(ESP_ERR_ESPNOW_NOT_FOUND). Sin este registro, la
    # primera llamada a broadcast() (el propio BEACON) tumbaba la tarea
    # asyncio que lo emite.
    downlink = EspNowDownlink()

    assert BROADCAST_MAC in downlink._esp._peers


def test_unicast_pool_leaves_room_for_the_permanent_broadcast_peer():
    # El límite real de ESP-IDF es 20 peers en total. El broadcast ocupa un
    # slot fijo y permanente, así que el pool LRU de unicast debe caber en
    # los 19 restantes, no en 20 -- si no, el 20° cargador unicast haría que
    # el total supere el límite real del chip.
    downlink = EspNowDownlink()
    for cid in range(1, MAX_PEERS + 1):
        downlink.register_charger_mac(cid, mac_for(cid))
        downlink.send(cid, b"x")

    assert len(downlink._esp._peers) == MAX_PEERS + 1  # + el broadcast permanente
    assert MAX_PEERS <= 19


def test_send_returns_false_instead_of_raising_when_the_peer_does_not_ack():
    # Encontrado en hardware real: espnow.send() con sync=True lanza
    # OSError(ETIMEDOUT) cuando el peer no responde a nivel de radio (fuera
    # de rango, apagado) -- un caso NORMAL de operación, no una excepción.
    # Si se propaga, tumba el ciclo de rebalanceo entero (ver
    # docs/80-plan-de-pruebas.md). El adaptador debe absorberla y devolver
    # False, dejando que los reintentos de nivel de aplicación (ya
    # existentes en core/rebalance.py) se encarguen.
    downlink = EspNowDownlink()
    downlink.register_charger_mac(charger_id=2, mac=mac_for(2))
    downlink._esp.send = _raise_etimedout

    result = downlink.send(charger_id=2, frame_bytes=b"hello")

    assert result is False


def _raise_etimedout(*args, **kwargs):
    raise OSError(116, "ETIMEDOUT")
