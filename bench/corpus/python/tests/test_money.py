import pytest

from shopkit.money import format_cents, percent_of, to_cents


@pytest.mark.parametrize("raw,want", [("0", 0), ("1", 100), ("12.34", 1234), ("0.005", 1), ("0.004", 0), ("1,299.99", 129999),
                                      (" 7.5 ", 750), ("100.995", 10100), ("-2.50", -250), ("3.14159", 314), ("999999.99", 99999999), ("0.01", 1)])
def test_to_cents(raw, want):
    assert to_cents(raw) == want


@pytest.mark.parametrize("cents,pct,want", [(1000, 10, 100), (1299, 7.25, 94), (2499, 6.25, 156), (1, 50, 1), (3, 50, 2), (0, 15, 0),
                                            (8999, 4.0, 360), (12345, 0, 0), (995, 5, 50), (1850, 7.25, 134), (2000, 12.5, 250), (7, 10, 1)])
def test_percent_of(cents, pct, want):
    assert percent_of(cents, pct) == want


@pytest.mark.parametrize("cents,want", [(0, "$0.00"), (5, "$0.05"), (1234, "$12.34"), (100000, "$1,000.00"), (-250, "-$2.50"),
                                        (99999999, "$999,999.99"), (10, "$0.10"), (101, "$1.01")])
def test_format_cents(cents, want):
    assert format_cents(cents) == want


def test_format_cents_symbol():
    assert format_cents(1234, "€") == "€12.34"
