"""Generates the JUnit tests from the Python corpus's golden values, so both languages test the same behaviour."""
import json, pathlib
g = json.loads(pathlib.Path("../python/tests/golden.json").read_text())
import sys; sys.path.insert(0, "../python/tests"); sys.path.insert(0, "../python")
pathlib.Path("../python/tests/golden.json")  # noqa
import test_order
lt = "\n".join(f'      "{k.split(":")[0]},{k.split(":")[1]},{v}",' for k, v in g["line_total"].items())
tx = "\n".join(f'      "{k.replace(":", ",")},{v}",' for k, v in g["tax"].items())
orders = []
for name, (region, lines, coupon, express) in test_order.ORDERS.items():
    adds = "".join(f'.add("{s}", {q})' for s, q in lines)
    orders.append(f'      Arguments.of("{name}", new Order("{region}", "{coupon}", {str(express).lower()}){adds}, {g["order_total"][name]}L, {g["order_tax"][name]}L),')
src = f'''package shopkit;

import static org.junit.jupiter.api.Assertions.*;

import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;

class ShopkitTest {{
  @ParameterizedTest(name = "toCents({{0}})")
  @CsvSource(delimiter = '|', value = {{"0|0", "1|100", "12.34|1234", "0.005|1", "0.004|0", "1,299.99|129999", " 7.5 |750", "100.995|10100", "-2.50|-250", "3.14159|314", "0.01|1"}})
  void toCents(String raw, long want) {{ assertEquals(want, Money.toCents(raw)); }}

  @ParameterizedTest(name = "percentOf({{0}}, {{1}})")
  @CsvSource({{"1000,10,100", "1299,7.25,94", "2499,6.25,156", "1,50,1", "3,50,2", "0,15,0", "8999,4.0,360", "12345,0,0", "995,5,50", "1850,7.25,134", "2000,12.5,250", "7,10,1"}})
  void percentOf(long cents, double pct, long want) {{ assertEquals(want, Money.percentOf(cents, pct)); }}

  @ParameterizedTest(name = "format({{0}})")
  @CsvSource(delimiter = '|', value = {{"0|$0.00", "5|$0.05", "1234|$12.34", "100000|$1,000.00", "-250|-$2.50", "10|$0.10", "101|$1.01"}})
  void format(long cents, String want) {{ assertEquals(want, Money.format(cents)); }}

  @ParameterizedTest(name = "tierDiscount({{0}})")
  @CsvSource({{"1,0", "4,0", "5,5", "9,5", "10,10", "11,10", "50,10", "0,0"}})
  void tierDiscount(int qty, double want) {{ assertEquals(want, Pricing.tierDiscount(qty)); }}

  @ParameterizedTest(name = "lineTotal({{0}}, {{1}})")
  @CsvSource({{
{lt}
  }})
  void lineTotal(String sku, int qty, long want) {{ assertEquals(want, Pricing.lineTotal(sku, qty)); }}

  @Test void lineTotalRejectsZero() {{ assertThrows(IllegalArgumentException.class, () -> Pricing.lineTotal("TEA-01", 0)); }}

  @ParameterizedTest(name = "applyCoupon({{0}}, {{1}})")
  @CsvSource({{"10000,WELCOME10,9000", "2500,FLAT5,2000", "2499,FLAT5,2499", "1000,'',1000", "1999,' welcome10 ',1799", "5000,flat5,4500"}})
  void applyCoupon(long subtotal, String code, long want) {{ assertEquals(want, Pricing.applyCoupon(subtotal, code)); }}

  @ParameterizedTest(name = "rateFor({{0}}, {{1}})")
  @CsvSource({{"CA,grocery,0", "CA,books,7.25", "NY,apparel,0", "NY,home,4", "TX,grocery,6.25", "OR,electronics,0"}})
  void rateFor(String region, String category, double want) {{ assertEquals(want, Tax.rateFor(region, category)); }}

  @ParameterizedTest(name = "taxForLine({{0}}, {{1}}, {{2}})")
  @CsvSource({{
{tx}
  }})
  void taxForLine(String region, String sku, long cents, long want) {{ assertEquals(want, Tax.taxForLine(region, sku, cents)); }}

  @ParameterizedTest(name = "shipping({{0}}, {{1}}, {{2}})")
  @CsvSource({{"250,1000,false,499", "1000,1000,false,499", "1001,1000,false,649", "2500,4999,false,799", "2500,5000,false,0", "120,9000,false,0",
      "120,9000,true,998", "980,100,true,998", "3000,100,true,1598", "0,0,false,499", "5001,100,false,1249", "1999,4999,true,1298"}})
  void shipping(int weight, long subtotal, boolean express, long want) {{ assertEquals(want, Shipping.cents(weight, subtotal, express)); }}

  static Stream<Arguments> orders() {{
    return Stream.of(
{chr(10).join(orders).rstrip(",")}
    );
  }}

  @ParameterizedTest(name = "orderTotal({{0}})")
  @MethodSource("orders")
  void orderTotal(String name, Order o, long total, long tax) {{ assertEquals(total, o.total(), name); }}

  @ParameterizedTest(name = "orderTax({{0}})")
  @MethodSource("orders")
  void orderTax(String name, Order o, long total, long tax) {{ assertEquals(tax, o.tax(), name); }}
}}
'''
pathlib.Path("src/test/java/shopkit/ShopkitTest.java").write_text(src)
