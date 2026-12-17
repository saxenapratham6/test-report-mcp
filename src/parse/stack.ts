import type { Location } from "../model.js";

/**
 * Pull source locations out of a failure body. Covers the stack formats of the
 * runners that emit JUnit XML most often. Frames inside dependency folders and the
 * standard library are dropped, and the innermost frame comes first, so the first
 * location is usually the line in the user's code that raised.
 */
const PATTERNS: RegExp[] = [
  // Python: File "tests/test_x.py", line 12, in test_y
  /File "([^"]+)", line (\d+)/g,
  // pytest short tracebacks: tests/test_x.py:12: AssertionError
  /^([\w./\\-]+\.py):(\d+):/gm,
  // Node / V8: at fn (src/a.ts:10:5)  or  at src/a.ts:10:5
  /\(?((?:[A-Za-z]:)?[\w@./\\-]+\.(?:[cm]?[jt]sx?|vue|svelte)):(\d+):\d+\)?/g,
  // Go: /home/u/x/foo_test.go:23: message   or   foo_test.go:23 +0x1d
  /((?:[A-Za-z]:)?[\w./\\-]+\.go):(\d+)/g,
  // Rust: at src/lib.rs:10:5 / panicked at src/lib.rs:10:5
  /((?:[\w.-]+\/)*[\w.-]+\.rs):(\d+):\d+/g,
  // C#: in C:\x\Y.cs:line 42
  /in ((?:[A-Za-z]:)?[^:\n]+\.cs):line (\d+)/g,
  // Ruby: spec/x_spec.rb:12:in `block'
  /([\w./\\-]+\.rb):(\d+):in/g,
];

const NOISE =
  /(node_modules|site-packages|dist-packages|\/usr\/lib\/|\/lib\/python\d|<frozen |internal\/|node:internal|\/go\/src\/runtime\/|\/rustc\/|\bjdk\.internal\b|^java\.|\/\.cargo\/registry\/|_pytest\/|pluggy\/|\/jest-circus\/|\/vitest\/|\/mocha\/)/;

// JVM frames name the class, not the path: "at com.x.Y.method(Y.java:42)". The frame's
// package decides whether it is library code.
const JVM = /at\s+(?:[\w.-]+\/)?([\w$.]+)\(([\w$-]+\.(?:java|kt|scala|groovy)):(\d+)\)/g;
const JVM_NOISE = /^(java|javax|jdk|sun|com\.sun|kotlin|scala|org\.junit|org\.opentest4j|org\.apache\.maven|org\.gradle|org\.testng|org\.assertj|org\.hamcrest|org\.mockito|worker\.org\.gradle)\./;

export function extractLocations(body: string | undefined, max = 5): Location[] {
  if (!body) return [];
  const found: { loc: Location; index: number }[] = [];
  JVM.lastIndex = 0;
  for (let m = JVM.exec(body); m; m = JVM.exec(body)) {
    const [, frame, file, line] = m;
    if (!frame || !file || JVM_NOISE.test(frame)) continue;
    // Report the path the build uses: package folders + file name.
    const pkg = frame.split(".").slice(0, -2).join("/");
    found.push({ loc: { file: pkg ? `${pkg}/${file}` : file, line: Number(line) }, index: m.index });
  }
  for (const re of PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(body); m; m = re.exec(body)) {
      const file = m[1];
      const line = Number(m[2]);
      if (!file || !Number.isFinite(line) || NOISE.test(file)) continue;
      found.push({ loc: { file, line }, index: m.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  // Python prints tracebacks outermost call first; every other format here prints the
  // innermost frame first. Put the innermost frame (where it raised) first for all of them.
  const pythonOnly = found.length > 0 && found.every((f) => /\.py$/.test(f.loc.file));
  if (pythonOnly) found.reverse();
  const seen = new Set<string>();
  const out: Location[] = [];
  for (const { loc } of found) {
    const key = `${loc.file}:${loc.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(loc);
    if (out.length >= max) break;
  }
  return out;
}
