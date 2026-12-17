package shopkit;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class Money {
  private Money() {}

  /** Parse "12.34" into cents, rounding half up. */
  public static long toCents(String amount) {
    BigDecimal v = new BigDecimal(amount.strip().replace(",", ""));
    return v.movePointRight(2).setScale(0, RoundingMode.HALF_UP).longValueExact();
  }

  /** pct percent of an amount, rounded half up to the cent. */
  public static long percentOf(long cents, double pct) {
    BigDecimal exact = BigDecimal.valueOf(cents).multiply(new BigDecimal(Double.toString(pct))).divide(BigDecimal.valueOf(100));
    return exact.setScale(0, RoundingMode.HALF_UP).longValueExact();
  }

  public static String format(long cents) {
    String sign = cents < 0 ? "-" : "";
    long a = Math.abs(cents);
    return String.format("%s$%,d.%02d", sign, a / 100, a % 100);
  }
}
