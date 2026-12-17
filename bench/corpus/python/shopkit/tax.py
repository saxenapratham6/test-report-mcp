from .catalog import lookup
from .money import percent_of

# Rates by region and category, in percent.
RATES = {
    "CA": {"default": 7.25, "grocery": 0.0},
    "NY": {"default": 4.0, "apparel": 0.0},
    "TX": {"default": 6.25},
    "OR": {"default": 0.0},
}


def rate_for(region: str, category: str) -> float:
    table = RATES[region]
    return table.get(category, table["default"])


def tax_for_line(region: str, sku: str, line_cents: int) -> int:
    return percent_of(line_cents, rate_for(region, lookup(sku).category))
