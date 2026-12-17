package shopkit;

public final class Pricing {
  private Pricing() {}

  static final int[][] TIERS = {{10, 10}, {5, 5}, {1, 0}};

  public static double tierDiscount(int qty) {
    for (int[] t : TIERS) {
      if (qty >= t[0]) return t[1];
    }
    return 0;
  }

  public static long lineTotal(String sku, int qty) {
    if (qty <= 0) throw new IllegalArgumentException("quantity must be positive, got " + qty);
    long gross = Catalog.lookup(sku).priceCents() * qty;
    return gross - Money.percentOf(gross, tierDiscount(qty));
  }

  public static long applyCoupon(long subtotal, String code) {
    String c = code.strip().toUpperCase();
    switch (c) {
      case "WELCOME10": return subtotal - Money.percentOf(subtotal, 10);
      case "FLAT5": return subtotal >= 2500 ? subtotal - 500 : subtotal;
      case "": return subtotal;
      default: throw new IllegalArgumentException("invalid coupon '" + code + "'");
    }
  }
}
