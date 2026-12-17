import pytest

from shopkit.parse import parse_line, parse_price_list


@pytest.mark.parametrize("text,want", [("2 x TEA-01", ("TEA-01", 2)), ("10x mug-02", ("MUG-02", 10)), ("  1 X BK-03 ", ("BK-03", 1)),
                                       ("3 x sock-05", ("SOCK-05", 3)), ("12 x KB-04", ("KB-04", 12))])
def test_parse_line(text, want):
    assert parse_line(text) == want


@pytest.mark.parametrize("text", ["x TEA-01", "2 TEA-01", "2 x TEA01", "", "two x TEA-01"])
def test_parse_line_rejects(text):
    with pytest.raises(ValueError, match="cannot parse order line"):
        parse_line(text)


def test_price_list():
    csv = 'sku,price\nTEA-01,12.99\nKB-04,"1,089.50"\nMUG-02, 18.5\n'
    assert parse_price_list(csv) == {"TEA-01": 1299, "KB-04": 108950, "MUG-02": 1850}
