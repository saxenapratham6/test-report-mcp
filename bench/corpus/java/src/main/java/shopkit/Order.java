package shopkit;

import java.util.ArrayList;
import java.util.List;

public final class Order {
  private record Line(String sku, int qty) {}

  private final String region;
  private final List<Line> lines = new ArrayList<>();
  private final String coupon;
  private final boolean express;

  public Order(String region, String coupon, boolean express) {
    this.region = region;
    this.coupon = coupon;
    this.express = express;
  }

  public Order add(String sku, int qty) {
    lines.add(new Line(sku, qty));
    return this;
  }

  public long subtotal() {
    return lines.stream().mapToLong(l -> Pricing.lineTotal(l.sku(), l.qty())).sum();
  }

  public long discountedSubtotal() {
    return Pricing.applyCoupon(subtotal(), coupon);
  }

  public long tax() {
    return lines.stream().mapToLong(l -> Tax.taxForLine(region, l.sku(), Pricing.lineTotal(l.sku(), l.qty()))).sum();
  }

  public int weight() {
    return lines.stream().mapToInt(l -> Catalog.lookup(l.sku()).weightG() * l.qty()).sum();
  }

  public long shipping() {
    return Shipping.cents(weight(), discountedSubtotal(), express);
  }

  public long total() {
    return discountedSubtotal() + tax() + shipping();
  }
}
