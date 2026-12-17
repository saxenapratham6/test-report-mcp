import { isFailing, type Location, type Report, type Status, type TestCase } from "../model.js";
import { meaningfulLine, truncate } from "../parse/junit.js";
import { extractLocations } from "../parse/stack.js";
import { failureType, signatureOf } from "./signature.js";

/**
 * Merge repeated entries of one test inside one report file. Runners that retry
 * (pytest-rerunfailures, jest retryTimes, some Go wrappers) write one <testcase> per
 * attempt; the last entry is the final outcome and the earlier ones become attempts.
 * The same test in two different files (say, a CI matrix) stays as two cases.
 */
export function collapseRetries(cases: TestCase[]): TestCase[] {
  const byKey = new Map<string, TestCase>();
  for (const tc of cases) {
    const key = `${tc.source}\u0000${tc.id}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...tc, attempts: [...tc.attempts] });
      continue;
    }
    byKey.set(key, {
      ...tc,
      // Runners only retry after a failure. pytest-rerunfailures writes those earlier attempts
      // as empty <testcase> elements, which would otherwise read as passes.
      attempts: [
        ...prev.attempts,
        prev.status === "passed"
          ? { status: "failed" as const, message: "(earlier attempt; the runner recorded no details)" }
          : { status: prev.status, message: prev.message },
        ...tc.attempts,
      ],
      durationSec: prev.durationSec + tc.durationSec,
    });
  }
  return [...byKey.values()];
}

export const isFlakyInRun = (tc: TestCase): boolean =>
  tc.status === "passed" && tc.attempts.some((a) => isFailing(a.status));

export interface Summary {
  files: number;
  total: number;
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
  /** Passed only after a retry. Counted inside `passed`. */
  flakyInRun: number;
  passRate: number;
  durationSec: number;
  suites: { name: string; total: number; failing: number; durationSec: number }[];
  warnings: string[];
}

export function summarize(report: Report, topSuites = 10): Summary {
  const cases = collapseRetries(report.cases);
  const count = (s: Status) => cases.filter((c) => c.status === s).length;
  const passed = count("passed");
  const failed = count("failed");
  const errors = count("error");
  const skipped = count("skipped");
  const ran = passed + failed + errors;
  const suites = new Map<string, { name: string; total: number; failing: number; durationSec: number }>();
  for (const c of cases) {
    const s = suites.get(c.suite) ?? { name: c.suite, total: 0, failing: 0, durationSec: 0 };
    s.total++;
    if (isFailing(c.status)) s.failing++;
    s.durationSec += c.durationSec;
    suites.set(c.suite, s);
  }
  return {
    files: report.sources.length,
    total: cases.length,
    passed,
    failed,
    errors,
    skipped,
    flakyInRun: cases.filter(isFlakyInRun).length,
    passRate: ran ? round(passed / ran, 4) : 1,
    durationSec: round(cases.reduce((a, c) => a + c.durationSec, 0), 3),
    suites: [...suites.values()]
      .sort((a, b) => b.failing - a.failing || b.durationSec - a.durationSec)
      .slice(0, topSuites)
      .map((s) => ({ ...s, durationSec: round(s.durationSec, 3) })),
    warnings: report.warnings,
  };
}

export interface FailureGroup {
  signature: string;
  count: number;
  type?: string;
  example: string;
  tests: string[];
  /** Most common source locations across the group's stack traces. */
  locations: (Location & { hits: number })[];
}

export function groupFailures(report: Report, opts: { limit?: number; testsPerGroup?: number } = {}): {
  totalFailing: number;
  rollups: number;
  groups: FailureGroup[];
} {
  const limit = opts.limit ?? 20;
  const per = opts.testsPerGroup ?? 10;
  const all = collapseRetries(report.cases).filter((c) => isFailing(c.status));
  const failing = all.filter((c) => !isRollup(c, all));
  const groups = new Map<string, { cases: TestCase[] }>();
  for (const c of failing) {
    const sig = signatureOf(c);
    const g = groups.get(sig) ?? { cases: [] };
    g.cases.push(c);
    groups.set(sig, g);
  }
  const out: FailureGroup[] = [...groups.entries()]
    .sort((a, b) => b[1].cases.length - a[1].cases.length || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([signature, g]) => {
      const locHits = new Map<string, Location & { hits: number }>();
      for (const c of g.cases) {
        const locs = extractLocations(c.details ?? c.message);
        if (locs.length === 0 && c.file && c.line) locs.push({ file: c.file, line: c.line });
        for (const l of locs) {
          const k = `${l.file}:${l.line}`;
          const h = locHits.get(k) ?? { ...l, hits: 0 };
          h.hits++;
          locHits.set(k, h);
        }
      }
      const first = g.cases[0]!;
      return {
        signature,
        count: g.cases.length,
        type: failureType(first).type,
        example: truncate(failureType(first).message.replace(/\s+/g, " ").trim(), 160),
        tests: g.cases.slice(0, per).map((c) => c.id),
        locations: [...locHits.values()].sort((a, b) => b.hits - a.hits).slice(0, 5),
      };
    });
  return { totalFailing: failing.length, rollups: all.length - failing.length, groups: out };
}

/**
 * Go marks a parent test failed when a subtest fails. When the parent's own output has
 * nothing but the RUN/FAIL framing, it adds no information, so it is left out of the groups.
 */
export function isRollup(c: TestCase, failing: TestCase[]): boolean {
  if (meaningfulLine(c.details) !== undefined) return false;
  const prefix = `${c.id}/`;
  return failing.some((o) => o !== c && o.source === c.source && o.id.startsWith(prefix));
}

export interface Comparison {
  base: { total: number; failing: number };
  head: { total: number; failing: number };
  newFailures: { id: string; message?: string; wasStatus: Status | "absent" }[];
  fixed: string[];
  stillFailing: string[];
  addedTests: number;
  removedTests: string[];
  slower: { id: string; baseSec: number; headSec: number }[];
}

/** One status per test id across a whole report: failing wins, then passed, then skipped. */
export function statusById(report: Report): Map<string, TestCase> {
  const rank: Record<Status, number> = { error: 3, failed: 3, passed: 2, skipped: 1 };
  const out = new Map<string, TestCase>();
  for (const c of collapseRetries(report.cases)) {
    const prev = out.get(c.id);
    if (!prev || rank[c.status] > rank[prev.status]) out.set(c.id, c);
  }
  return out;
}

export function compareRuns(base: Report, head: Report, limit = 50): Comparison {
  const b = statusById(base);
  const h = statusById(head);
  const failingIn = (m: Map<string, TestCase>) => [...m.values()].filter((c) => isFailing(c.status));
  const newFailures: Comparison["newFailures"] = [];
  const stillFailing: string[] = [];
  const fixed: string[] = [];
  const slower: Comparison["slower"] = [];
  for (const [id, c] of h) {
    const prev = b.get(id);
    if (isFailing(c.status)) {
      if (prev && isFailing(prev.status)) stillFailing.push(id);
      else newFailures.push({ id, message: c.message, wasStatus: prev ? prev.status : "absent" });
    } else if (prev && isFailing(prev.status) && c.status === "passed") fixed.push(id);
    if (prev && c.status === "passed" && prev.status === "passed") {
      if (c.durationSec >= 1 && c.durationSec >= 2 * prev.durationSec) {
        slower.push({ id, baseSec: round(prev.durationSec, 3), headSec: round(c.durationSec, 3) });
      }
    }
  }
  const removed = [...b.keys()].filter((id) => !h.has(id));
  return {
    base: { total: b.size, failing: failingIn(b).length },
    head: { total: h.size, failing: failingIn(h).length },
    newFailures: newFailures.slice(0, limit),
    fixed: fixed.slice(0, limit),
    stillFailing: stillFailing.slice(0, limit),
    addedTests: [...h.keys()].filter((id) => !b.has(id)).length,
    removedTests: removed.slice(0, limit),
    slower: slower.sort((x, y) => y.headSec / y.baseSec - x.headSec / x.baseSec).slice(0, limit),
  };
}

export interface FlakyTest {
  id: string;
  /** "retry": passed after a retry inside one run. "history": passed and failed across runs. */
  evidence: "retry" | "history";
  runs: number;
  failures: number;
  /** Status changes between consecutive runs, divided by (runs - 1). */
  flipRate: number;
  pattern: string;
  lastMessage?: string;
}

/**
 * Flaky = the same test both passed and failed with no change that explains it.
 * `runs` is oldest first. A test that passes, then fails every run after a point,
 * is a likely regression and is reported separately, not as flaky.
 */
export function detectFlaky(runs: Report[], limit = 50): {
  flaky: FlakyTest[];
  likelyRegressions: { id: string; firstFailingRun: number }[];
} {
  const histories = new Map<string, (TestCase | undefined)[]>();
  runs.forEach((r, i) => {
    for (const [id, c] of statusById(r)) {
      const h = histories.get(id) ?? new Array<TestCase | undefined>(runs.length).fill(undefined);
      h[i] = c;
      histories.set(id, h);
    }
  });

  const flaky: FlakyTest[] = [];
  const likelyRegressions: { id: string; firstFailingRun: number }[] = [];
  for (const [id, hist] of histories) {
    const seen = hist.filter((c): c is TestCase => c !== undefined && c.status !== "skipped");
    const retried = seen.filter(isFlakyInRun);
    const marks = hist.map((c) =>
      !c ? "." : c.status === "skipped" ? "s" : isFailing(c.status) ? "F" : isFlakyInRun(c) ? "f" : "P",
    );
    const pattern = marks.join("");
    const fails = seen.filter((c) => isFailing(c.status)).length;
    const passes = seen.length - fails;
    const lastFail = [...seen].reverse().find((c) => isFailing(c.status) || isFlakyInRun(c));
    const outcomes = marks.filter((m) => m === "P" || m === "F" || m === "f").map((m) => (m === "F" ? 1 : 0));
    let flips = 0;
    for (let i = 1; i < outcomes.length; i++) if (outcomes[i] !== outcomes[i - 1]) flips++;
    const flipRate = outcomes.length > 1 ? round(flips / (outcomes.length - 1), 3) : 0;

    if (fails > 0 && passes > 0) {
      // P...PF...F with one flip: a change broke it.
      const firstF = outcomes.indexOf(1);
      if (flips === 1 && firstF > 0 && outcomes.slice(firstF).every((o) => o === 1) && retried.length === 0) {
        likelyRegressions.push({ id, firstFailingRun: marks.findIndex((m) => m === "F") });
        continue;
      }
      flaky.push({
        id,
        evidence: retried.length ? "retry" : "history",
        runs: seen.length,
        failures: fails + retried.length,
        flipRate,
        pattern,
        lastMessage: lastFail?.message ?? lastFail?.attempts.find((a) => isFailing(a.status))?.message,
      });
    } else if (retried.length) {
      flaky.push({
        id,
        evidence: "retry",
        runs: seen.length,
        failures: retried.length,
        flipRate,
        pattern,
        lastMessage: retried.at(-1)?.attempts.find((a) => isFailing(a.status))?.message,
      });
    }
  }
  flaky.sort((a, b) => b.flipRate - a.flipRate || b.failures - a.failures || a.id.localeCompare(b.id));
  return { flaky: flaky.slice(0, limit), likelyRegressions: likelyRegressions.slice(0, limit) };
}

export function slowest(report: Report, limit = 10): { id: string; durationSec: number; status: Status; source: string }[] {
  return collapseRetries(report.cases)
    .sort((a, b) => b.durationSec - a.durationSec)
    .slice(0, limit)
    .map((c) => ({ id: c.id, durationSec: round(c.durationSec, 3), status: c.status, source: c.source }));
}

export function findTests(report: Report, query: string, limit = 5): TestCase[] {
  const cases = collapseRetries(report.cases);
  const exact = cases.filter((c) => c.id === query);
  if (exact.length) return exact.slice(0, limit);
  const q = query.toLowerCase();
  const hits = cases.filter((c) => c.id.toLowerCase().includes(q));
  // Failing matches first: that is almost always what the caller wants.
  return hits.sort((a, b) => Number(isFailing(b.status)) - Number(isFailing(a.status))).slice(0, limit);
}

export const round = (n: number, d: number): number => Math.round(n * 10 ** d) / 10 ** d;
