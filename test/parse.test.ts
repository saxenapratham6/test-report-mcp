import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collapseRetries, isFlakyInRun } from "../src/analyze/index.js";
import { failureType, normalizeMessage, signatureOf } from "../src/analyze/signature.js";
import type { TestCase } from "../src/model.js";
import { meaningfulLine, parseJUnit, ReportParseError } from "../src/parse/junit.js";
import { extractLocations } from "../src/parse/stack.js";

const fx = (p: string) => readFileSync(new URL(`./fixtures/${p}`, import.meta.url), "utf8");
const counts = (p: string) => {
  const cases = collapseRetries(parseJUnit(fx(p), p));
  const by = (s: string) => cases.filter((c) => c.status === s).length;
  return { total: cases.length, passed: by("passed"), failed: by("failed"), error: by("error"), skipped: by("skipped"), flaky: cases.filter(isFlakyInRun).length };
};

describe("real runner output", () => {
  it.each([
    // file, total, passed, failed, error, skipped, passed-after-retry
    ["pytest/base.xml", 10, 8, 1, 0, 1, 1],
    ["pytest/head.xml", 10, 7, 2, 0, 1, 1],
    ["jest/base.xml", 8, 6, 1, 0, 1, 0],
    ["jest/head.xml", 8, 5, 2, 0, 1, 0],
    ["go/base.xml", 8, 6, 1, 0, 1, 0],
    ["go/head.xml", 8, 4, 3, 0, 1, 0],
    ["surefire/base.xml", 8, 6, 0, 1, 1, 1],
    ["surefire/head.xml", 8, 5, 1, 1, 1, 1],
  ])("%s", (file, total, passed, failed, error, skipped, flaky) => {
    expect(counts(file)).toEqual({ total, passed, failed, error, skipped, flaky });
  });

  it("decodes entities and keeps the exception type (Surefire)", () => {
    const c = parseJUnit(fx("surefire/head.xml"), "x").find((t) => t.name === "parseQtyGarbage")!;
    expect(c.status).toBe("error");
    expect(c.type).toBe("java.lang.NumberFormatException");
    expect(c.message).toBe('For input string: "x"');
    expect(c.attempts.map((a) => a.status)).toEqual(["error", "error"]);
  });

  it("uses the failure body when the message is a placeholder (Go)", () => {
    const c = parseJUnit(fx("go/head.xml"), "x").find((t) => t.name === "TestParseQtyGarbage")!;
    expect(c.message).toMatch(/^cart_test\.go:\d+: unexpected error: strconv\.Atoi/);
  });

  it("treats pytest-rerunfailures' empty earlier entries as failed attempts", () => {
    const c = collapseRetries(parseJUnit(fx("pytest/base.xml"), "x")).find((t) => t.name === "test_price_cache_flaky")!;
    expect(c.status).toBe("passed");
    expect(c.attempts).toHaveLength(1);
    expect(isFlakyInRun(c)).toBe(true);
  });
});

describe("parser edge cases", () => {
  it("handles nested suites, bare testcases and odd attributes", () => {
    const xml = `<testsuites><testsuite name="outer"><testsuite name="inner" file="a.py">
      <testcase name="t1" time="1,234.5"/><testcase name="t2" classname="C"><skipped/></testcase>
    </testsuite></testsuite></testsuites>`;
    const cases = parseJUnit(xml, "x");
    expect(cases.map((c) => [c.id, c.status, c.durationSec, c.file])).toEqual([
      ["inner::t1", "passed", 1234.5, "a.py"],
      ["C::t2", "skipped", 0, "a.py"],
    ]);
    expect(parseJUnit(`<testcase name="solo"><failure message="m"/></testcase>`, "x")[0]!.status).toBe("failed");
  });

  it("rejects DOCTYPE entity declarations (billion laughs)", () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><testsuite><testcase name="&lol2;"/></testsuite>`;
    expect(() => parseJUnit(xml, "x")).toThrow(ReportParseError);
  });

  it("rejects files that are not test reports", () => {
    expect(() => parseJUnit("<html><body/></html>", "x")).toThrow(/no <testsuites>/);
    expect(() => parseJUnit("not xml <<<", "x")).toThrow(ReportParseError);
  });
});

describe("signatures", () => {
  it("masks volatile parts so the same cause groups together", () => {
    expect(normalizeMessage("expected: <900> but was: <899>")).toBe(normalizeMessage("expected: <12> but was: <13>"));
    expect(normalizeMessage("timeout after 0x7ffe12 at 2026-01-02T03:04:05Z in /tmp/abc/x.db")).toBe("timeout after <hex> at <time> in <tmp>");
    expect(normalizeMessage("user 'alice' not found")).toBe(normalizeMessage("user 'bob' not found"));
    expect(normalizeMessage("id 3f1c2a44-1111-2222-3333-444455556666")).toBe("id <uuid>");
  });

  it("keeps pytest's assert line and function names, not argument values or diffs", () => {
    const a = "AssertionError: assert 12340 == 11691\n +  where 12340 = line_total('TEA-01', 10)";
    const b = "AssertionError: assert 99 == 98\n +  where 99 = line_total('KB-04', [1, 2])";
    expect(normalizeMessage(a)).toBe(normalizeMessage(b));
    expect(normalizeMessage(a)).toContain("line_total(…)");
    expect(normalizeMessage("AssertionError: assert '…x' == '…y'\n  Skipping 40 identical leading characters\n  - a\n  + b")).toBe("AssertionError: assert '…' == '…'");
  });

  it("drops JUnit 5 assertion labels", () => {
    expect(normalizeMessage("heavy-OR ==> expected: <1> but was: <2>")).toBe(normalizeMessage("light-NY ==> expected: <3> but was: <4>"));
  });

  it("reads the exception type from the message when the attribute is missing", () => {
    const tc = (message: string, details = ""): TestCase => ({ id: "x", suite: "", classname: "", name: "x", status: "failed", durationSec: 0, message, details, attempts: [], source: "r.xml" });
    expect(failureType(tc("assert 1 == 2"))).toEqual({ type: "AssertionError", message: "assert 1 == 2" });
    expect(failureType(tc("AssertionError: assert 1 == 2"))).toEqual({ type: "AssertionError", message: "assert 1 == 2" });
    // Two broken assertions with the same bare message stay apart: the assertion line is part of the signature.
    expect(signatureOf(tc("assert 1 == 2", "tests/test_a.py:9: AssertionError"))).not.toBe(signatureOf(tc("assert 1 == 2", "tests/test_a.py:30: AssertionError")));
    expect(signatureOf(tc("KeyError: 'a'", "x.py:3: KeyError"))).toBe(signatureOf(tc("KeyError: 'b'", "x.py:9: KeyError")));
  });

  it("finds the first meaningful line in Go output", () => {
    expect(meaningfulLine("=== RUN   TestX\n    x_test.go:9: boom\n--- FAIL: TestX (0.00s)")).toBe("x_test.go:9: boom");
    expect(meaningfulLine("=== RUN   TestX\n--- FAIL: TestX (0.00s)\n")).toBeUndefined();
  });
});

describe("stack locations", () => {
  it.each([
    ["python", 'Traceback:\n  File "/usr/lib/python3.12/json/__init__.py", line 3, in x\n  File "app/cart.py", line 15, in parse', "app/cart.py:15"],
    ["pytest short", "test_cart.py:12: AssertionError", "test_cart.py:12"],
    ["node", "Error: x\n    at fn (/app/node_modules/lib/i.js:1:1)\n    at total (/app/src/cart.ts:10:5)", "/app/src/cart.ts:10"],
    ["java", "e\n\tat java.base/java.lang.Integer.parseInt(Integer.java:662)\n\tat shop.Cart.parseQty(Cart.java:13)", "shop/Cart.java:13"],
    ["go", "    cart_test.go:28: unexpected error", "cart_test.go:28"],
    ["rust", "thread 'x' panicked at src/lib.rs:10:5:\nboom", "src/lib.rs:10"],
    ["csharp", "   at Shop.CartTests.Total() in /src/Shop.Tests/CartTests.cs:line 42", "/src/Shop.Tests/CartTests.cs:42"],
    ["ruby", "spec/cart_spec.rb:12:in `block (2 levels)'", "spec/cart_spec.rb:12"],
  ])("%s", (_, body, want) => {
    const [first] = extractLocations(body);
    expect(first && `${first.file}:${first.line}`).toBe(want);
  });

  it("puts the innermost Python frame first", () => {
    const tb = "tests/test_p.py:28: in test_x\n    line_total('mug-02', 1)\nshopkit/pricing.py:18: in line_total\n    p = lookup(sku)\nshopkit/catalog.py:25: KeyError";
    expect(extractLocations(tb).map((l) => `${l.file}:${l.line}`)).toEqual(["shopkit/catalog.py:25", "shopkit/pricing.py:18", "tests/test_p.py:28"]);
  });

  it("drops library frames", () => {
    expect(extractLocations("at x (/a/node_modules/b/c.js:1:2)\n  File \"/x/site-packages/y.py\", line 3")).toEqual([]);
  });
});
