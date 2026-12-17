import pytest

from conftest import GOLDEN
from shopkit.order import Order

ORDERS = {
    "single-tea-CA": ("CA", [("TEA-01", 1)], "", False),
    "mugs-bulk-NY": ("NY", [("MUG-02", 6)], "", False),
    "books-tier10-TX": ("TX", [("BK-03", 10)], "", False),
    "keyboard-express-OR": ("OR", [("KB-04", 1)], "", True),
    "mixed-CA-coupon": ("CA", [("TEA-01", 3), ("MUG-02", 1), ("SOCK-05", 2)], "WELCOME10", False),
    "socks-NY": ("NY", [("SOCK-05", 12)], "", False),
    "flat5-TX": ("TX", [("BK-03", 1), ("TEA-01", 1)], "FLAT5", False),
    "heavy-OR": ("OR", [("KB-04", 3), ("BK-03", 4)], "", True),
    "grocery-only-CA": ("CA", [("TEA-01", 20)], "", False),
    "everything-NY": ("NY", [("TEA-01", 1), ("MUG-02", 2), ("BK-03", 3), ("KB-04", 1), ("SOCK-05", 5)], "WELCOME10", True),
    "under-free-shipping-TX": ("TX", [("MUG-02", 2)], "", False),
    "coupon-lowercase-CA": ("CA", [("KB-04", 2)], "welcome10", False),
}


def build(name):
    region, lines, coupon, express = ORDERS[name]
    o = Order(region, coupon=coupon, express=express)
    for sku, qty in lines:
        o.add(sku, qty)
    return o


@pytest.mark.parametrize("name", ORDERS)
def test_order_total(name):
    assert build(name).total() == GOLDEN["order_total"][name]


@pytest.mark.parametrize("name", ORDERS)
def test_order_tax(name):
    assert build(name).tax() == GOLDEN["order_tax"][name]


@pytest.mark.parametrize("name", ["single-tea-CA", "mixed-CA-coupon", "everything-NY"])
def test_receipt(name):
    assert build(name).receipt() == GOLDEN["receipt"][name]
