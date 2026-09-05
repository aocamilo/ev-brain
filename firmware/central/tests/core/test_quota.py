import pytest

from core.quota import EnergyQuota, QuotaExhaustedError


def test_new_quota_has_remaining_wh_equal_to_granted():
    quota = EnergyQuota(granted_wh=5_000)

    assert quota.remaining_wh == 5_000


def test_consuming_energy_reduces_remaining():
    quota = EnergyQuota(granted_wh=5_000)

    quota.consume(energy_wh_delta=200)

    assert quota.remaining_wh == 4_800


def test_is_exhausted_false_while_remaining_positive():
    quota = EnergyQuota(granted_wh=5_000)
    quota.consume(energy_wh_delta=200)

    assert quota.is_exhausted() is False


def test_is_exhausted_true_exactly_at_zero():
    quota = EnergyQuota(granted_wh=200)

    quota.consume(energy_wh_delta=200)

    assert quota.is_exhausted() is True


def test_remaining_never_goes_negative_even_if_delta_overshoots():
    quota = EnergyQuota(granted_wh=200)

    quota.consume(energy_wh_delta=500)

    assert quota.remaining_wh == 0


def test_consuming_after_exhausted_raises():
    quota = EnergyQuota(granted_wh=200)
    quota.consume(energy_wh_delta=200)

    with pytest.raises(QuotaExhaustedError):
        quota.consume(energy_wh_delta=1)


def test_renew_extends_remaining_with_a_fresh_grant_from_the_server():
    quota = EnergyQuota(granted_wh=5_000)
    quota.consume(energy_wh_delta=4_900)

    quota.renew(new_granted_wh=5_000)

    assert quota.remaining_wh == 5_000
