import { XMLParser } from "fast-xml-parser";
import type { Attempt, Status, TestCase } from "../model.js";

/**
 * Parser for the JUnit XML family. One parser covers the dialects that real tools emit:
 * Ant/Jenkins JUnit, Maven Surefire and Failsafe (including flaky/rerun elements),
 * pytest --junitxml (xunit1 and xunit2), jest-junit, go-junit-report and gotestsum,
 * and anything else that nests <testcase> under <testsuite> or <testsuites>.
 */

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  // Entities: XML built-ins, numeric references (&#10; is common in pytest and Go reports)
  // and HTML named entities. DOCTYPE entity declarations are rejected before parsing,
  // so billion-laughs style expansion is not possible.
  processEntities: true,
  htmlEntities: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  cdataPropName: false,
  isArray: (name) =>
    [
      "testsuite",
      "testcase",
      "failure",
      "error",
      "skipped",
      "flakyFailure",
      "flakyError",
      "rerunFailure",
      "rerunError",
      "property",
      "system-out",
      "system-err",
    ].includes(name),
});

type Node = Record<string, unknown>;

const asArray = (v: unknown): Node[] =>
  v === undefined || v === null ? [] : Array.isArray(v) ? (v as Node[]) : [v as Node];

const str = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "object" && "#text" in (v as Node)) return str((v as Node)["#text"]);
  return undefined;
};

const text = (node: unknown): string | undefined => {
  const t = typeof node === "string" ? node : str((node as Node | undefined)?.["#text"]);
  const trimmed = t?.trim();
  return trimmed ? trimmed : undefined;
};

const attr = (node: Node | undefined, name: string): string | undefined => {
  const v = node?.[`@${name}`];
  return v === undefined ? undefined : String(v);
};

const num = (v: string | undefined): number => {
  if (!v) return 0;
  // Some tools write "1,234.5" or "12.3s".
  const n = Number.parseFloat(v.replace(/,/g, "").replace(/s$/, ""));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const firstLine = (s: string | undefined): string | undefined => {
  if (!s) return undefined;
  const line = s.split(/\r?\n/).find((l) => l.trim().length > 0);
  return line?.trim();
};

const joinStreams = (nodes: Node[]): string | undefined => {
  const parts = nodes.map((n) => text(n)).filter((t): t is string => Boolean(t));
  return parts.length ? parts.join("\n") : undefined;
};

/** Collect every <testsuite>, however deeply nested (some tools nest suites in suites). */
function collectSuites(node: Node, out: Node[]): void {
  for (const s of asArray(node["testsuite"])) {
    out.push(s);
    collectSuites(s, out);
  }
}

export class ReportParseError extends Error {}

export function parseJUnit(xml: string, source: string): TestCase[] {
  if (/<!DOCTYPE[^>]*\[/i.test(xml)) {
    throw new ReportParseError("inline DOCTYPE declarations are not accepted");
  }
  let doc: Node;
  try {
    doc = parser.parse(xml) as Node;
  } catch (e) {
    throw new ReportParseError(`not well-formed XML: ${(e as Error).message}`);
  }

  const suites: Node[] = [];
  const roots = asArray(doc["testsuites"]);
  for (const r of roots) collectSuites(r, suites);
  collectSuites(doc, suites);
  // A bare <testcase> root (rare, but seen in hand-rolled reporters).
  const bare = asArray(doc["testcase"]);
  if (suites.length === 0 && bare.length === 0) {
    throw new ReportParseError("no <testsuites>, <testsuite> or <testcase> element found");
  }
  if (bare.length) suites.push({ testcase: bare, "@name": "(root)" });

  const cases: TestCase[] = [];
  for (const suite of suites) {
    const suiteName = attr(suite, "name") ?? "(unnamed suite)";
    const suiteFile = attr(suite, "file") ?? attr(suite, "filepath");
    for (const tc of asArray(suite["testcase"])) {
      cases.push(toCase(tc, suiteName, suiteFile, source));
    }
  }
  return cases;
}

function toCase(tc: Node, suiteName: string, suiteFile: string | undefined, source: string): TestCase {
  const name = attr(tc, "name") ?? "(unnamed test)";
  const classname = attr(tc, "classname") ?? attr(tc, "class") ?? "";
  const failures = asArray(tc["failure"]);
  const errors = asArray(tc["error"]);
  const skipped = asArray(tc["skipped"]);
  const prior: Attempt[] = [
    ...asArray(tc["flakyFailure"]).map((a) => attempt(a, "failed")),
    ...asArray(tc["flakyError"]).map((a) => attempt(a, "error")),
    ...asArray(tc["rerunFailure"]).map((a) => attempt(a, "failed")),
    ...asArray(tc["rerunError"]).map((a) => attempt(a, "error")),
  ];

  let status: Status = "passed";
  let outcome: Node | undefined;
  if (failures.length) {
    status = "failed";
    outcome = failures[0];
  } else if (errors.length) {
    status = "error";
    outcome = errors[0];
  } else if (skipped.length || attr(tc, "status") === "skipped" || attr(tc, "skipped") === "true") {
    status = "skipped";
    outcome = skipped[0];
  }

  const details = outcome ? text(outcome) : undefined;
  const rawMessage = attr(outcome, "message")?.trim();
  // go-junit-report and gotestsum write message="Failed"; the real message is in the body.
  const message = rawMessage && !GENERIC.has(rawMessage.toLowerCase()) ? rawMessage : meaningfulLine(details) ?? rawMessage;

  // Surefire: <flakyFailure> on a passing case = earlier failed attempts; <rerunFailure> on a
  // failing case = extra attempts that also failed. Either way they ran before the final outcome.
  const attempts = prior;

  const line = attr(tc, "line");
  return {
    id: `${classname || suiteName}::${name}`,
    suite: suiteName,
    classname,
    name,
    status,
    durationSec: num(attr(tc, "time")),
    file: attr(tc, "file") ?? suiteFile,
    line: line && /^\d+$/.test(line) ? Number(line) : undefined,
    message: message ? truncate(message, 500) : undefined,
    type: attr(outcome, "type"),
    details,
    stdout: joinStreams(asArray(tc["system-out"])),
    stderr: joinStreams(asArray(tc["system-err"])),
    attempts,
    source,
  };
}

const GENERIC = new Set(["failed", "failure", "error", "fail", "skipped", "test failed"]);

/** First line of a failure body that says something: skips Go's "=== RUN" / "--- FAIL" framing. */
export function meaningfulLine(body: string | undefined): string | undefined {
  if (!body) return undefined;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(=== (RUN|PAUSE|CONT|NAME)|--- (FAIL|PASS|SKIP):|FAIL$|PASS$|ok\s)/.test(line)) continue;
    return line;
  }
  return undefined;
}

function attempt(node: Node, status: Status): Attempt {
  return { status, message: attr(node, "message") ?? firstLine(text(node)) };
}

export const truncate = (s: string, max: number): string =>
  s.length <= max ? s : `${s.slice(0, max)}… [${s.length - max} more chars]`;
