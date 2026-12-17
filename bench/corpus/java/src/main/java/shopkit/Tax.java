package shopkit;

import java.util.Map;

public final class Tax {
  private Tax() {}

  static final Map<String, Map<String, Double>> RATES = Map.of(
      "CA", Map.of("default", 7.25, "grocery", 0.0),
      "NY", Map.of("default", 4.0, "apparel", 0.0),
      "TX", Map.of("default", 6.25),
      "OR", Map.of("default", 0.0));

  public static double rateFor(String region, String category) {
    Map<String, Double> table = RATES.get(region);
    if (table == null) throw new IllegalArgumentException("unknown region " + region);
    return table.getOrDefault(category, table.get("default"));
  }

  public static long taxForLine(String region, String sku, long lineCents) {
    return Money.percentOf(lineCents, rateFor(region, Catalog.lookup(sku).category()));
  }
}
