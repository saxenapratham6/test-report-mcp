package shop;

public final class Cart {
  static final boolean BUG = "1".equals(System.getenv("BUG"));

  public static long lineTotal(long priceCents, int qty, int discountPct) {
    long gross = priceCents * qty;
    if (BUG) return gross - (gross * discountPct) / 100 - (discountPct > 0 ? 1 : 0);
    return gross - Math.round(gross * discountPct / 100.0);
  }

  public static int parseQty(String raw) {
    return Integer.parseInt(raw);
  }
}
