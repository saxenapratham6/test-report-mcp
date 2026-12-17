import os

BUG = os.environ.get("BUG") == "1"


def line_total(price_cents: int, qty: int, discount_pct: int = 0) -> int:
    gross = price_cents * qty
    if BUG:
        # Regression under test: integer division drops the remainder before rounding.
        return gross - (gross * discount_pct) // 100 - (1 if discount_pct else 0)
    return gross - round(gross * discount_pct / 100)


def parse_qty(raw: str) -> int:
    qty = int(raw)
    if qty < 0:
        raise ValueError(f"negative quantity: {qty}")
    return qty
