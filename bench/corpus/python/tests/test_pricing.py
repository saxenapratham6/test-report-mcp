import pytest

from conftest import GOLDEN
from shopkit.pricing import apply_coupon, line_total, tier_discount


@pytest.mark.parametrize("qty,want", [(1, 0.0), (4, 0.0), (5, 5.0), (9, 5.0), (10, 10.0), (11, 10.0), (50, 10.0), (0, 0.0)])
def test_tier_discount(qty, want):
    assert tier_discount(qty) == want


@pytest.mark.parametrize("sku,qty", [tuple(k.split(":")[0:1]) + (int(k.split(":")[1]),) for k in GOLDEN["line_total"]])
def test_line_total(sku, qty):
    assert line_total(sku, qty) == GOLDEN["line_total"][f"{sku}:{qty}"]


def test_line_total_rejects_zero():
    with pytest.raises(ValueError, match="quantity must be positive"):
        line_total("TEA-01", 0)


def test_line_total_unknown_sku():
    with pytest.raises(KeyError):
        line_total("NOPE-99", 1)


def test_line_total_sku_is_case_insensitive():
    assert line_total("tea-01", 2) == line_total("TEA-01", 2)


@pytest.mark.parametrize("subtotal,code,want", [(10000, "WELCOME10", 9000), (2500, "FLAT5", 2000), (2499, "FLAT5", 2499), (1000, "", 1000),
                                                (1999, " welcome10 ", 1799), (5000, "flat5", 4500)])
def test_apply_coupon(subtotal, code, want):
    assert apply_coupon(subtotal, code) == want


def test_apply_coupon_invalid():
    with pytest.raises(ValueError, match="invalid coupon"):
        apply_coupon(1000, "FREE100")
