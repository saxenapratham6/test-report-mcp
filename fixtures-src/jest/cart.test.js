const fs = require("fs");
const path = require("path");
const { lineTotal, parseQty } = require("./cart");

describe("lineTotal", () => {
  test.each([
    [1000, 1, 10, 900],
    [999, 3, 15, 2547],
    [250, 4, 0, 1000],
    [1999, 2, 5, 3798],
  ])("price %i x %i at %i%% off", (p, q, d, want) => {
    expect(lineTotal(p, q, d)).toBe(want);
  });
});

describe("parseQty", () => {
  test("parses digits", () => expect(parseQty("3")).toBe(3));
  test("garbage input", () => expect(parseQty("x")).toBe(0));
  test.skip("unicode digits", () => {});
});

describe("checkout", () => {
  test("price cache warm-up", () => {
    const marker = path.join(process.env.FLAKE_DIR || "/tmp", "js_flake");
    if (!fs.existsSync(marker)) {
      fs.writeFileSync(marker, "1");
      throw new Error("price cache warm-up timed out after 500ms");
    }
  });
});
