import re

from .money import to_cents

LINE = re.compile(r"^\s*(?P<qty>\d+)\s*[xX]\s*(?P<sku>[A-Za-z]+-\d+)\s*$")


def parse_line(text: str) -> tuple[str, int]:
    m = LINE.match(text)
    if not m:
        raise ValueError(f"cannot parse order line {text!r}")
    return m.group("sku").upper(), int(m.group("qty"))


def parse_price_list(csv_text: str) -> dict[str, int]:
    out: dict[str, int] = {}
    for raw in csv_text.strip().splitlines()[1:]:
        sku, price = (p.strip() for p in raw.split(",", 1))
        out[sku] = to_cents(price.strip('"'))
    return out
