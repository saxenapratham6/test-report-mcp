package shopkit;

import static org.junit.jupiter.api.Assertions.*;

import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;

class ShopkitTest {
  @ParameterizedTest(name = "toCents({0})")
  @CsvSource(delimiter = '|', value = {"0|0", "1|100", "12.34|1234", "0.005|1", "0.004|0", "1,299.99|129999", " 7.5 |750", "100.995|10100", "-2.50|-250", "3.14159|314", "0.01|1"})
  void toCents(String raw, long want) { assertEquals(want, Money.toCents(raw)); }

  @ParameterizedTest(name = "percentOf({0}, {1})")
  @CsvSource({"1000,10,100", "1299,7.25,94", "2499,6.25,156", "1,50,1", "3,50,2", "0,15,0", "8999,4.0,360", "12345,0,0", "995,5,50", "1850,7.25,134", "2000,12.5,250", "7,10,1"})
  void percentOf(long cents, double pct, long want) { assertEquals(want, Money.percentOf(cents, pct)); }

  @ParameterizedTest(name = "format({0})")
  @CsvSource(delimiter = '|', value = {"0|$0.00", "5|$0.05", "1234|$12.34", "100000|$1,000.00", "-250|-$2.50", "10|$0.10", "101|$1.01"})
  void format(long cents, String want) { assertEquals(want, Money.format(cents)); }

  @ParameterizedTest(name = "tierDiscount({0})")
  @CsvSource({"1,0", "4,0", "5,5", "9,5", "10,10", "11,10", "50,10", "0,0"})
  void tierDiscount(int qty, double want) { assertEquals(want, Pricing.tierDiscount(qty)); }

  @ParameterizedTest(name = "lineTotal({0}, {1})")
  @CsvSource({
      "TEA-01,1,1299",
      "TEA-01,3,3897",
      "TEA-01,5,6170",
      "TEA-01,7,8638",
      "TEA-01,10,11691",
      "TEA-01,25,29227",
      "MUG-02,1,1850",
      "MUG-02,3,5550",
      "MUG-02,5,8787",
      "MUG-02,7,12302",
      "MUG-02,10,16650",
      "MUG-02,25,41625",
      "BK-03,1,2499",
      "BK-03,3,7497",
      "BK-03,5,11870",
      "BK-03,7,16618",
      "BK-03,10,22491",
      "BK-03,25,56227",
      "KB-04,1,8999",
      "KB-04,3,26997",
      "KB-04,5,42745",
      "KB-04,7,59843",
      "KB-04,10,80991",
      "KB-04,25,202477",
      "SOCK-05,1,1450",
      "SOCK-05,3,4350",
      "SOCK-05,5,6887",
      "SOCK-05,7,9642",
      "SOCK-05,10,13050",
      "SOCK-05,25,32625",
  })
  void lineTotal(String sku, int qty, long want) { assertEquals(want, Pricing.lineTotal(sku, qty)); }

  @Test void lineTotalRejectsZero() { assertThrows(IllegalArgumentException.class, () -> Pricing.lineTotal("TEA-01", 0)); }

  @ParameterizedTest(name = "applyCoupon({0}, {1})")
  @CsvSource({"10000,WELCOME10,9000", "2500,FLAT5,2000", "2499,FLAT5,2499", "1000,'',1000", "1999,' welcome10 ',1799", "5000,flat5,4500"})
  void applyCoupon(long subtotal, String code, long want) { assertEquals(want, Pricing.applyCoupon(subtotal, code)); }

  @ParameterizedTest(name = "rateFor({0}, {1})")
  @CsvSource({"CA,grocery,0", "CA,books,7.25", "NY,apparel,0", "NY,home,4", "TX,grocery,6.25", "OR,electronics,0"})
  void rateFor(String region, String category, double want) { assertEquals(want, Tax.rateFor(region, category)); }

  @ParameterizedTest(name = "taxForLine({0}, {1}, {2})")
  @CsvSource({
      "CA,TEA-01,1299,0",
      "CA,TEA-01,12345,0",
      "CA,MUG-02,1850,134",
      "CA,MUG-02,12345,895",
      "CA,BK-03,2499,181",
      "CA,BK-03,12345,895",
      "CA,KB-04,8999,652",
      "CA,KB-04,12345,895",
      "CA,SOCK-05,1450,105",
      "CA,SOCK-05,12345,895",
      "NY,TEA-01,1299,52",
      "NY,TEA-01,12345,494",
      "NY,MUG-02,1850,74",
      "NY,MUG-02,12345,494",
      "NY,BK-03,2499,100",
      "NY,BK-03,12345,494",
      "NY,KB-04,8999,360",
      "NY,KB-04,12345,494",
      "NY,SOCK-05,1450,0",
      "NY,SOCK-05,12345,0",
      "TX,TEA-01,1299,81",
      "TX,TEA-01,12345,772",
      "TX,MUG-02,1850,116",
      "TX,MUG-02,12345,772",
      "TX,BK-03,2499,156",
      "TX,BK-03,12345,772",
      "TX,KB-04,8999,562",
      "TX,KB-04,12345,772",
      "TX,SOCK-05,1450,91",
      "TX,SOCK-05,12345,772",
      "OR,TEA-01,1299,0",
      "OR,TEA-01,12345,0",
      "OR,MUG-02,1850,0",
      "OR,MUG-02,12345,0",
      "OR,BK-03,2499,0",
      "OR,BK-03,12345,0",
      "OR,KB-04,8999,0",
      "OR,KB-04,12345,0",
      "OR,SOCK-05,1450,0",
      "OR,SOCK-05,12345,0",
  })
  void taxForLine(String region, String sku, long cents, long want) { assertEquals(want, Tax.taxForLine(region, sku, cents)); }

  @ParameterizedTest(name = "shipping({0}, {1}, {2})")
  @CsvSource({"250,1000,false,499", "1000,1000,false,499", "1001,1000,false,649", "2500,4999,false,799", "2500,5000,false,0", "120,9000,false,0",
      "120,9000,true,998", "980,100,true,998", "3000,100,true,1598", "0,0,false,499", "5001,100,false,1249", "1999,4999,true,1298"})
  void shipping(int weight, long subtotal, boolean express, long want) { assertEquals(want, Shipping.cents(weight, subtotal, express)); }

  static Stream<Arguments> orders() {
    return Stream.of(
      Arguments.of("single-tea-CA", new Order("CA", "", false).add("TEA-01", 1), 1798L, 0L),
      Arguments.of("mugs-bulk-NY", new Order("NY", "", false).add("MUG-02", 6), 10967L, 422L),
      Arguments.of("books-tier10-TX", new Order("TX", "", false).add("BK-03", 10), 23897L, 1406L),
      Arguments.of("keyboard-express-OR", new Order("OR", "", true).add("KB-04", 1), 9997L, 0L),
      Arguments.of("mixed-CA-coupon", new Order("CA", "WELCOME10", false).add("TEA-01", 3).add("MUG-02", 1).add("SOCK-05", 2), 8126L, 344L),
      Arguments.of("socks-NY", new Order("NY", "", false).add("SOCK-05", 12), 15660L, 0L),
      Arguments.of("flat5-TX", new Order("TX", "FLAT5", false).add("BK-03", 1).add("TEA-01", 1), 4034L, 237L),
      Arguments.of("heavy-OR", new Order("OR", "", true).add("KB-04", 3).add("BK-03", 4), 39491L, 0L),
      Arguments.of("grocery-only-CA", new Order("CA", "", false).add("TEA-01", 20), 23382L, 0L),
      Arguments.of("everything-NY", new Order("NY", "WELCOME10", true).add("TEA-01", 1).add("MUG-02", 2).add("BK-03", 3).add("KB-04", 1).add("SOCK-05", 5), 28602L, 860L),
      Arguments.of("under-free-shipping-TX", new Order("TX", "", false).add("MUG-02", 2), 4430L, 231L),
      Arguments.of("coupon-lowercase-CA", new Order("CA", "welcome10", false).add("KB-04", 2), 17503L, 1305L)
    );
  }

  @ParameterizedTest(name = "orderTotal({0})")
  @MethodSource("orders")
  void orderTotal(String name, Order o, long total, long tax) { assertEquals(total, o.total(), name); }

  @ParameterizedTest(name = "orderTax({0})")
  @MethodSource("orders")
  void orderTax(String name, Order o, long total, long tax) { assertEquals(tax, o.tax(), name); }
}
