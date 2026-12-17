import os
import pathlib
import time

import pytest

from cart import line_total, parse_qty


@pytest.mark.parametrize("price,qty,disc,want", [(1000, 1, 10, 900), (999, 3, 15, 2547), (250, 4, 0, 1000), (1999, 2, 5, 3798)])
def test_line_total(price, qty, disc, want):
    assert line_total(price, qty, disc) == want


def test_parse_qty():
    assert parse_qty("3") == 3


def test_parse_qty_rejects_negative():
    with pytest.raises(ValueError):
        parse_qty("-1")


def test_parse_qty_garbage():
    # Bug in the test itself: int("x") raises, nothing catches it.
    assert parse_qty("x") == 0


@pytest.mark.skip(reason="tax service not mocked yet")
def test_tax():
    pass


def test_inventory_sync_slow():
    time.sleep(1.2)


def test_price_cache_flaky():
    # Fails on the first attempt of each run, passes on retry: a real flake pattern.
    marker = pathlib.Path(os.environ.get("FLAKE_DIR", "/tmp")) / "py_flake"
    if not marker.exists():
        marker.write_text("1")
        raise TimeoutError("price cache warm-up timed out after 0.5s")
