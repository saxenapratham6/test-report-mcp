/**
 * Bug-injection benchmark for test-report-mcp.
 *
 * For each hand-written mutation (and each pair of mutations) in bench/bugs.json:
 *   1. copy the clean corpus to bench/work/<case>,
 *   2. apply the mutation(s),
 *   3. run the real test runner (pytest or Maven Surefire) to get JUnit XML,
 *   4. call the MCP server's list_failures tool on that XML over an in-memory transport,
 *   5. score the answer against what we know we broke.
 *
 * Usage: npx tsx bench/run.ts            (writes bench/results.json and bench/results.md)
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../src/server.js";
import { ReportStore } from "../src/io/files.js";
import { groupFailures, collapseRetries, isRollup } from "../src/analyze/index.js";
import { failureType } from "../src/analyze/signature.js";
import { parseJUnit } from "../src/parse/junit.js";
import { isFailing, type Report, type TestCase } from "../src/model.js";

type Lang = "python" | "java";
interface Bug { id: string; kind: "value" | "crash"; file: string; old: string; new: string; note: string }
interface Bugs { python: Bug[]; java: Bug[]; pairs: Record<Lang, [string, string][]> }

const HERE = resolve(import.meta.dirname);
const WORK = join(HERE, "work");
const bugs: Bugs = JSON.parse(readFileSync(join(HERE, "bugs.json"), "utf8"));
const PY = process.env.BENCH_PYTHON ?? "python3";

function copyCorpus(lang: Lang, name: string): string {
  const dst = join(WORK, name);
  rmSync(dst, { recursive: true, force: true });
  cpSync(join(HERE, "corpus", lang), dst, {
    recursive: true,
    filter: (src) => !/(\/target|__pycache__|\.pytest_cache)(\/|$)/.test(src),
  });
  return dst;
}

/** Applies a mutation and returns the 1-based line it starts on. */
function mutate(dir: string, bug: Bug): number {
  const p = join(dir, bug.file);
  const src = readFileSync(p, "utf8");
  const at = src.indexOf(bug.old);
  if (at < 0 || src.indexOf(bug.old, at + 1) >= 0) throw new Error(`${bug.id}: mutation must match exactly once`);
  writeFileSync(p, src.slice(0, at) + bug.new + src.slice(at + bug.old.length));
  return src.slice(0, at).split("\n").length;
}

function runTests(lang: Lang, dir: string): string[] {
  if (lang === "python") {
    const out = join(dir, "junit.xml");
    try {
      execFileSync(PY, ["-m", "pytest", "tests", "-q", "-p", "no:cacheprovider", `--junitxml=${out}`], {
        cwd: dir, stdio: "pipe",
      });
    } catch { /* failing tests exit non-zero; the XML is what we want */ }
    return [out];
  }
  execFileSync("mvn", ["-q", "-o", "test"], { cwd: dir, stdio: "pipe" });
  const rep = join(dir, "target", "surefire-reports");
  return readdirSync(rep).filter((f) => f.endsWith(".xml")).map((f) => join(rep, f));
}

function load(files: string[]): Report {
  const cases: TestCase[] = [];
  for (const f of files) cases.push(...parseJUnit(readFileSync(f, "utf8"), f));
  return { cases, sources: files, warnings: [] };
}

const failingIds = (r: Report): Set<string> =>
  new Set(collapseRetries(r.cases).filter((c) => isFailing(c.status)).map((c) => c.id));

async function listFailures(dir: string, files: string[]): Promise<string> {
  const store = new ReportStore([dir]);
  const server = createServer({ store });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: "bench", version: "0" });
  await client.connect(a);
  const res = await client.callTool({ name: "list_failures", arguments: { paths: files } });
  await client.close();
  return (res.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
}

interface Row {
  lang: Lang;
  case: string;
  bugs: string[];
  kinds: string[];
  failing: number;
  groups: number;
  mixedGroups: number;
  /** Bugs whose failures all land in groups that contain no other bug's failures. */
  bugsIsolated: number;
  /** Per bug: injected file:line among the top-3 locations of a group holding its failures. */
  lineTop3: boolean[];
  /** Within 3 lines of the injected line (the raise is often a line or two below the bug). */
  nearTop3: boolean[];
  fileTop3: boolean[];
  /** Grouping baselines on the same failures: by raw message, and by exception type only. */
  rawGroups: number;
  rawMixed: number;
  typeGroups: number;
  typeMixed: number;
  rawXmlChars: number;
  toolChars: number;
  parseMs: number;
}

const isTestFile = (f: string) => /(^|\/)(tests?\/|test_[^/]*\.py$|[^/]*Test\.java$)/.test(f);

async function runCase(lang: Lang, ids: string[], solo: Map<string, Set<string>>): Promise<Row> {
  const name = `${lang}-${ids.join("+")}`;
  const dir = copyCorpus(lang, name);
  const chosen = ids.map((id) => bugs[lang].find((b) => b.id === id)!);
  const lines = chosen.map((b) => mutate(dir, b));
  const files = runTests(lang, dir);
  const raw = files.reduce((n, f) => n + statSync(f).size, 0);

  const t0 = performance.now();
  const report = load(files);
  const grouped = groupFailures(report, { limit: 1000, testsPerGroup: 10_000 });
  const parseMs = performance.now() - t0;
  const fails = failingIds(report);
  if (ids.length === 1) solo.set(ids[0]!, fails);
  if (fails.size === 0) throw new Error(`${name}: the mutation broke no test`);

  // Attribute each failing test to the bug(s) that make it fail on their own.
  const owner = (t: string): string[] => ids.filter((id) => solo.get(id)?.has(t));
  let mixed = 0;
  const groupOwners = grouped.groups.map((g) => {
    const owners = new Set(g.tests.flatMap((t) => (owner(t).length === 1 ? owner(t) : [])));
    if (owners.size > 1) mixed++;
    return owners;
  });
  const isolated = ids.filter((id) => groupOwners.every((o) => !o.has(id) || o.size === 1)).length;

  const hit = (mode: "line" | "near" | "file") =>
    chosen.map((b, i) =>
      grouped.groups.some(
        (g) =>
          g.tests.some((t) => owner(t).length === 1 && owner(t)[0] === b.id) &&
          g.locations.slice(0, 3).some(
            (l) =>
              l.file.endsWith(b.file.replace(/^src\/main\/java\//, "")) &&
              (mode === "file" || (mode === "line" ? l.line === lines[i] : Math.abs(l.line - lines[i]!) <= 3)),
          ),
      ),
    );

  // Baselines: the same failing tests grouped by raw message, and by exception type alone.
  const all = collapseRetries(report.cases).filter((c) => isFailing(c.status));
  const failing = all.filter((c) => !isRollup(c, all));
  const baseline = (key: (c: TestCase) => string) => {
    const m = new Map<string, Set<string>>();
    for (const c of failing) {
      const k = key(c);
      const set = m.get(k) ?? new Set<string>();
      for (const o of owner(c.id).length === 1 ? owner(c.id) : []) set.add(o);
      m.set(k, set);
    }
    return { groups: m.size, mixed: [...m.values()].filter((o) => o.size > 1).length };
  };
  const rawB = baseline((c) => `${c.type ?? ""}: ${c.message ?? c.details ?? ""}`);
  const typeB = baseline((c) => failureType(c).type ?? "(none)");

  const toolText = await listFailures(dir, files);
  return {
    lang, case: name, bugs: ids, kinds: chosen.map((b) => b.kind),
    failing: fails.size, groups: grouped.groups.length, mixedGroups: mixed, bugsIsolated: isolated,
    lineTop3: hit("line"), nearTop3: hit("near"), fileTop3: hit("file"),
    rawGroups: rawB.groups, rawMixed: rawB.mixed, typeGroups: typeB.groups, typeMixed: typeB.mixed,
    rawXmlChars: raw, toolChars: toolText.length, parseMs: Math.round(parseMs * 10) / 10,
  };
}

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${Math.round((100 * n) / d)}%`);

async function main() {
  mkdirSync(WORK, { recursive: true });
  const rows: Row[] = [];
  for (const lang of ["python", "java"] as Lang[]) {
    if (lang === "java" && !existsSync(join(process.env.HOME ?? "", ".m2"))) continue;
    // Clean run first: the corpus must be green before anything is injected.
    const clean = copyCorpus(lang, `${lang}-clean`);
    const cleanFails = failingIds(load(runTests(lang, clean))).size;
    if (cleanFails) throw new Error(`${lang} corpus has ${cleanFails} failing tests before injection`);
    const solo = new Map<string, Set<string>>();
    for (const b of bugs[lang]) { rows.push(await runCase(lang, [b.id], solo)); console.error("done", rows.at(-1)!.case); }
    for (const p of bugs.pairs[lang]) { rows.push(await runCase(lang, p, solo)); console.error("done", rows.at(-1)!.case); }
  }
  writeFileSync(join(HERE, "results.json"), JSON.stringify(rows, null, 2) + "\n");

  const md: string[] = [];
  const sum = (sel: Row[], f: (r: Row) => number) => sel.reduce((n, r) => n + f(r), 0);
  const agg = (sel: Row[]) => {
    const per = sel.flatMap((r) => r.kinds.map((k, i) => ({ k, line: r.lineTop3[i], near: r.nearTop3[i], file: r.fileTop3[i] })));
    const crash = per.filter((p) => p.k === "crash");
    const value = per.filter((p) => p.k === "value");
    return {
      cases: sel.length,
      bugs: sum(sel, (r) => r.bugs.length),
      failing: sum(sel, (r) => r.failing),
      groups: sum(sel, (r) => r.groups),
      mixed: sum(sel, (r) => r.mixedGroups),
      rawGroups: sum(sel, (r) => r.rawGroups),
      typeGroups: sum(sel, (r) => r.typeGroups),
      typeMixed: sum(sel, (r) => r.typeMixed),
      crashLine: `${crash.filter((p) => p.line).length}/${crash.length}`,
      crashNear: `${crash.filter((p) => p.near).length}/${crash.length}`,
      crashFile: `${crash.filter((p) => p.file).length}/${crash.length}`,
      valueFile: `${value.filter((p) => p.file).length}/${value.length}`,
      ratio: (sum(sel, (r) => r.rawXmlChars) / sum(sel, (r) => r.toolChars)).toFixed(0),
    };
  };
  const sets: [string, Row[]][] = [
    ["Python, one bug", rows.filter((r) => r.lang === "python" && r.bugs.length === 1)],
    ["Python, two bugs", rows.filter((r) => r.lang === "python" && r.bugs.length === 2)],
    ["Java, one bug", rows.filter((r) => r.lang === "java" && r.bugs.length === 1)],
    ["Java, two bugs", rows.filter((r) => r.lang === "java" && r.bugs.length === 2)],
  ];
  md.push("### Grouping", "", "| Runs | Bugs | Failing tests | Groups (raw message) | Groups (exception type) | Groups (test-report-mcp) | Groups mixing two bugs: type / ours |", "|---|---:|---:|---:|---:|---:|---:|");
  for (const [label, sel] of sets) {
    if (!sel.length) continue;
    const a = agg(sel);
    md.push(`| ${label} (${a.cases}) | ${a.bugs} | ${a.failing} | ${a.rawGroups} | ${a.typeGroups} | ${a.groups} | ${a.typeMixed} / ${a.mixed} |`);
  }
  md.push("", "### Localization and size", "", "| Runs | Crash bugs: buggy file in top 3 | Exact line in top 3 | Within 3 lines | Wrong-value bugs: buggy file in top 3 | JUnit XML / tool output |", "|---|---:|---:|---:|---:|---:|");
  for (const [label, sel] of sets) {
    if (!sel.length) continue;
    const a = agg(sel);
    md.push(`| ${label} | ${a.crashFile} | ${a.crashLine} | ${a.crashNear} | ${a.valueFile} | ${a.ratio}x smaller |`);
  }
  md.push("", "### Per run", "", "| Run | Kinds | Failing | Groups | Mixed | Exact line | Within 3 | File | XML chars | Tool chars |", "|---|---|---:|---:|---:|---|---|---|---:|---:|");
  const yn = (xs: boolean[]) => xs.map((x) => (x ? "yes" : "no")).join(", ");
  for (const r of rows) {
    md.push(`| ${r.case.replace(/^(python|java)-/, "")} | ${r.kinds.join(", ")} | ${r.failing} | ${r.groups} | ${r.mixedGroups} | ${yn(r.lineTop3)} | ${yn(r.nearTop3)} | ${yn(r.fileTop3)} | ${r.rawXmlChars} | ${r.toolChars} |`);
  }
  writeFileSync(join(HERE, "results.md"), md.join("\n") + "\n");
  console.log(md.join("\n"));
}

await main();
