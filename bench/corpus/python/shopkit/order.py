from dataclasses import dataclass, field

from .catalog import lookup
from .money import format_cents
from .pricing import apply_coupon, line_total
from .shipping import shipping_cents
from .tax import tax_for_line


@dataclass
class Order:
    region: str
    lines: list[tuple[str, int]] = field(default_factory=list)
    coupon: str = ""
    express: bool = False

    def add(self, sku: str, qty: int) -> "Order":
        self.lines.append((sku, qty))
        return self

    def subtotal(self) -> int:
        return sum(line_total(sku, qty) for sku, qty in self.lines)

    def discounted_subtotal(self) -> int:
        return apply_coupon(self.subtotal(), self.coupon)

    def tax(self) -> int:
        # Tax is charged on each line after volume discounts, before coupons.
        return sum(tax_for_line(self.region, sku, line_total(sku, qty)) for sku, qty in self.lines)

    def weight(self) -> int:
        return sum(lookup(sku).weight_g * qty for sku, qty in self.lines)

    def shipping(self) -> int:
        return shipping_cents(self.weight(), self.discounted_subtotal(), self.express)

    def total(self) -> int:
        return self.discounted_subtotal() + self.tax() + self.shipping()

    def receipt(self) -> str:
        return "\n".join(
            [f"{qty} x {lookup(sku).name}: {format_cents(line_total(sku, qty))}" for sku, qty in self.lines]
            + [f"Tax: {format_cents(self.tax())}", f"Shipping: {format_cents(self.shipping())}", f"Total: {format_cents(self.total())}"]
        )
