from adapters.nvs_storage import FileStorage


def test_get_returns_default_for_unknown_key(tmp_path):
    storage = FileStorage(path=str(tmp_path / "state.json"))

    assert storage.get("charger_seq", default=0) == 0


def test_set_then_get_returns_the_stored_value(tmp_path):
    storage = FileStorage(path=str(tmp_path / "state.json"))

    storage.set("charger_seq", 42)

    assert storage.get("charger_seq") == 42


def test_value_survives_across_instances_reading_the_same_file(tmp_path):
    path = str(tmp_path / "state.json")
    storage_a = FileStorage(path=path)
    storage_a.set("registry", [2, 3, 4])

    storage_b = FileStorage(path=path)

    assert storage_b.get("registry") == [2, 3, 4]
