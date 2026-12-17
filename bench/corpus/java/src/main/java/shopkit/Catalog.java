package shopkit;

import java.util.Map;

public final class Catalog {
  private Catalog() {}

  public record Product(String sku, String name, long priceCents, String category, int weightG) {}

  static final Map<String, Product> PRODUCTS = Map.of(
      "TEA-01", new Product("TEA-01", "Green tea", 1299, "grocery", 250),
      "MUG-02", new Product("MUG-02", "Stoneware mug", 1850, "home", 420),
      "BK-03", new Product("BK-03", "Field guide", 2499, "books", 610),
      "KB-04", new Product("KB-04", "Keyboard", 8999, "electronics", 980),
      "SOCK-05", new Product("SOCK-05", "Wool socks", 1450, "apparel", 120));

  public static Product lookup(String sku) {
    Product p = PRODUCTS.get(sku.strip().toUpperCase());
    if (p == null) throw new IllegalArgumentException("unknown sku '" + sku + "'");
    return p;
  }
}
