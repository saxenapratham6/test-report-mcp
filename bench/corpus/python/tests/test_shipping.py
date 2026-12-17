import pytest

from shopkit.shipping import shipping_cents


@pytest.mark.parametrize("weight,subtotal,express,want", [
    (250, 1000, False, 499), (1000, 1000, False, 499), (1001, 1000, False, 649), (2500, 4999, False, 799),
    (2500, 5000, False, 0), (120, 9000, False, 0), (120, 9000, True, 998), (980, 100, True, 998),
    (3000, 100, True, 1598), (0, 0, False, 499), (5001, 100, False, 1249), (1999, 4999, True, 1298),
])
def test_shipping(weight, subtotal, express, want):
    assert shipping_cents(weight, subtotal, express) == want
