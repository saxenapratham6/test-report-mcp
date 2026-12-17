import math

FREE_SHIPPING_CENTS = 5000


def shipping_cents(weight_g: int, subtotal_cents: int, express: bool = False) -> int:
    if subtotal_cents >= FREE_SHIPPING_CENTS and not express:
        return 0
    kilos = math.ceil(weight_g / 1000)
    base = 499 + 150 * max(kilos - 1, 0)
    return base * 2 if express else base
