import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AccessError, globToRegExp, ReportStore } from "../src/io/files.js";

const XML = (name: string, fail = false) =>
  `<testsuite name="s"><testcase classname="c" name="${name}">${fail ? '<failure message="boom"/>' : ""}</testcase></testsuite>`;

function tree() {
  const root = mkdtempSync(path.join(os.tmpdir(), "trm-"));
  mkdirSync(path.join(root, "a/b"), { recursive: true });
  writeFileSync(path.join(root, "a/one.xml"), XML("one"));
  writeFileSync(path.join(root, "a/b/two.xml"), XML("two", true));
  writeFileSync(path.join(root, "a/b/notes.txt"), "x");
  writeFileSync(path.join(root, "a/b/bad.xml"), "<html/>");
  const outside = mkdtempSync(path.join(os.tmpdir(), "trm-out-"));
  writeFileSync(path.join(outside, "secret.xml"), XML("secret"));
  symlinkSync(outside, path.join(root, "link"));
  return { root, outside };
}

describe("ReportStore", () => {
  it("reads folders recursively and skips non-reports with a warning", async () => {
    const { root } = tree();
    const r = await new ReportStore([root]).load(["a"]);
    expect(r.cases.map((c) => c.name).sort()).toEqual(["one", "two"]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/bad\.xml/);
  });

  it("expands globs", async () => {
    const { root } = tree();
    const r = await new ReportStore([root]).load(["a/**/t*.xml"]);
    expect(r.cases.map((c) => c.name)).toEqual(["two"]);
  });

  it("refuses paths outside the roots, including through symlinks and ..", async () => {
    const { root, outside } = tree();
    const s = new ReportStore([root]);
    await expect(s.load([path.join(outside, "secret.xml")])).rejects.toThrow(AccessError);
    await expect(s.load(["link/secret.xml"])).rejects.toThrow(/outside the allowed roots/);
    await expect(s.load(["../"])).rejects.toThrow(AccessError);
    await expect(s.load(["link/*.xml"])).rejects.toThrow(AccessError);
  });

  it("enforces the file size limit", async () => {
    const { root } = tree();
    const s = new ReportStore([root], { maxFileBytes: 10, maxFiles: 10, maxDepth: 5 });
    await expect(s.load(["a/one.xml"])).rejects.toThrow(/over the 10-byte limit/);
  });

  it("re-reads a file after it changes", async () => {
    const { root } = tree();
    const s = new ReportStore([root]);
    expect((await s.load(["a/one.xml"])).cases[0]!.status).toBe("passed");
    writeFileSync(path.join(root, "a/one.xml"), XML("one", true) + "  ");
    expect((await s.load(["a/one.xml"])).cases[0]!.status).toBe("failed");
  });
});

describe("globToRegExp", () => {
  it.each([
    ["/r/**/*.xml", "/r/x.xml", true],
    ["/r/**/*.xml", "/r/a/b/x.xml", true],
    ["/r/*.xml", "/r/a/x.xml", false],
    ["/r/TEST-?.xml", "/r/TEST-1.xml", true],
    ["/r/[ab].xml", "/r/c.xml", false],
  ])("%s ~ %s", (g, p, want) => {
    expect(globToRegExp(g).test(p)).toBe(want);
  });
});
