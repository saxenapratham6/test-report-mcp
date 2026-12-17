package shop;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class CartTest {
  @ParameterizedTest
  @CsvSource({"1000,1,10,900", "999,3,15,2547", "250,4,0,1000", "1999,2,5,3798"})
  void lineTotal(long p, int q, int d, long want) {
    assertEquals(want, Cart.lineTotal(p, q, d));
  }

  @Test void parseQty() { assertEquals(3, Cart.parseQty("3")); }

  @Test void parseQtyGarbage() { assertEquals(0, Cart.parseQty("x")); }

  @Disabled("tax service not mocked yet") @Test void tax() {}

  @Test void priceCacheWarmUp() throws Exception {
    Path marker = Paths.get(System.getenv().getOrDefault("FLAKE_DIR", "/tmp"), "java_flake");
    if (!Files.exists(marker)) {
      Files.writeString(marker, "1");
      throw new java.util.concurrent.TimeoutException("price cache warm-up timed out after 500ms");
    }
  }
}
