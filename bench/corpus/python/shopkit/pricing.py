from .catalog import lookup
from .money import percent_of

# Volume discount tiers: (minimum quantity, percent off).
TIERS = [(10, 10.0), (5, 5.0), (1, 0.0)]


def tier_discount(qty: int) -> float:
    for minimum, pct in TIERS:
        if qty >= minimum:
            return pct
    return 0.0


def line_total(sku: str, qty: int) -> int:
    if qty <= 0:
        raise ValueError(f"quantity must be positive, got {qty}")
    product = lookup(sku)
    gross = product.price_cents * qty
    return gross - percent_of(gross, tier_discount(qty))


def apply_coupon(subtotal: int, code: str) -> int:
    code = code.strip().upper()
    if code == "WELCOME10":
        return subtotal - percent_of(subtotal, 10)
    if code == "FLAT5":
        return subtotal - 500 if subtotal >= 2500 else subtotal
    if code == "":
        return subtotal
    raise ValueError(f"invalid coupon {code!r}")
