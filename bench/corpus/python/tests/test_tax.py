import pytest

from conftest import GOLDEN
from shopkit.tax import rate_for, tax_for_line


@pytest.mark.parametrize("region,category,want", [("CA", "grocery", 0.0), ("CA", "books", 7.25), ("NY", "apparel", 0.0), ("NY", "home", 4.0),
                                                  ("TX", "grocery", 6.25), ("OR", "electronics", 0.0)])
def test_rate_for(region, category, want):
    assert rate_for(region, category) == want


def test_unknown_region():
    with pytest.raises(KeyError):
        rate_for("ZZ", "books")


@pytest.mark.parametrize("key", list(GOLDEN["tax"]))
def test_tax_for_line(key):
    region, sku, cents = key.split(":")
    assert tax_for_line(region, sku, int(cents)) == GOLDEN["tax"][key]
