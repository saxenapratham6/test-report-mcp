package shopkit;

public final class Shipping {
  private Shipping() {}

  static final long FREE_SHIPPING_CENTS = 5000;

  public static long cents(int weightG, long subtotalCents, boolean express) {
    if (subtotalCents >= FREE_SHIPPING_CENTS && !express) return 0;
    long kilos = (weightG + 999) / 1000;
    long base = 499 + 150 * Math.max(kilos - 1, 0);
    return express ? base * 2 : base;
  }
}
