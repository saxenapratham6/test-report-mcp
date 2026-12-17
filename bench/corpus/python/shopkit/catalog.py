from dataclasses import dataclass


@dataclass(frozen=True)
class Product:
    sku: str
    name: str
    price_cents: int
    category: str
    weight_g: int


CATALOG = {
    "TEA-01": Product("TEA-01", "Green tea", 1299, "grocery", 250),
    "MUG-02": Product("MUG-02", "Stoneware mug", 1850, "home", 420),
    "BK-03": Product("BK-03", "Field guide", 2499, "books", 610),
    "KB-04": Product("KB-04", "Keyboard", 8999, "electronics", 980),
    "SOCK-05": Product("SOCK-05", "Wool socks", 1450, "apparel", 120),
}


def lookup(sku: str) -> Product:
    key = sku.strip().upper()
    if key not in CATALOG:
        raise KeyError(f"unknown sku {sku!r}")
    return CATALOG[key]
