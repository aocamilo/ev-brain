from adapters.espnow_radio import EspNowRadio


def test_activates_the_wlan_and_espnow_interfaces_on_construction():
    radio = EspNowRadio()

    assert radio._wlan.active() is True
    assert radio._esp.active() is True


def test_add_peer_registers_the_mac():
    radio = EspNowRadio()
    mac = b"\xaa\xbb\xcc\xdd\xee\xff"

    radio.add_peer(mac)

    assert mac in radio._esp._peers


def test_add_peer_twice_with_the_same_mac_does_not_re_register():
    radio = EspNowRadio()
    mac = b"\xaa\xbb\xcc\xdd\xee\xff"

    radio.add_peer(mac)
    radio.add_peer(mac)

    assert list(radio._esp._peers.keys()) == [mac]


def test_add_peer_with_a_different_mac_replaces_the_previous_one():
    radio = EspNowRadio()
    mac_a = b"\xaa\xaa\xaa\xaa\xaa\xaa"
    mac_b = b"\xbb\xbb\xbb\xbb\xbb\xbb"

    radio.add_peer(mac_a)
    radio.add_peer(mac_b)

    assert mac_a not in radio._esp._peers
    assert mac_b in radio._esp._peers


def test_send_without_a_known_peer_returns_false_instead_of_raising():
    radio = EspNowRadio()

    result = radio.send(b"hello")

    assert result is False


def test_send_after_add_peer_delegates_to_esp_send():
    radio = EspNowRadio()
    radio.add_peer(b"\xaa\xbb\xcc\xdd\xee\xff")

    result = radio.send(b"hello")

    assert result is True
