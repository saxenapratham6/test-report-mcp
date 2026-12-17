import type { TestCase } from "../model.js";
import { extractLocations } from "../parse/stack.js";

/**
 * A failure signature groups failures that share a root cause. It is the exception
 * type plus the first meaningful line of the message with volatile parts masked:
 * numbers, hex ids, UUIDs, timestamps, temp paths and quoted values.
 */
export function normalizeMessage(message: string): string {
  return maskArguments(pytestExplanation(message))
    // JUnit 5 puts the assertion's own label before "==>"; it usually names the case.
    .replace(/^[^\n]*?==> (?=expected)/, "")
    .replace(/\x1b\[[0-9;]*m/g, "") // ANSI colour codes
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, "<time>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
    .replace(/\b[0-9a-f]{12,}\b/gi, "<hex>")
    .replace(/(?:\/tmp|\/var\/folders|[A-Za-z]:\\Users\\[^\\]+\\AppData\\Local\\Temp)[^\s'"]*/g, "<tmp>")
    .replace(/'[^'\n]{1,200}'/g, "'…'")
    .replace(/"[^"\n]{1,200}"/g, '"…"')
    .replace(/(?<![A-Za-z_])[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

/**
 * pytest explains a failed assert with "+ where" lines and, for strings, a diff. The diff
 * and the repr of every argument differ from test to test, so keep the assert line and the
 * first two "where" lines, which name the functions involved.
 */
function pytestExplanation(message: string): string {
  const lines = message.split(/\r?\n/);
  if (lines.length < 2 || !/\bassert\b/.test(lines[0]!)) return message;
  const where = lines.filter((l) => /^\s*\+\s+where\b/.test(l)).slice(0, 2);
  return [lines[0]!.replace(/\s*Skipping \d+ identical.*$/, ""), ...where].join(" ");
}

/** Collapses argument lists and literals in brackets: `f(1, 'a', [2, 3])` becomes `f(…)`. */
function maskArguments(s: string): string {
  let prev: string;
  do {
    prev = s;
    s = s.replace(/\(([^()\n]{1,400})\)/g, (m, inner: string) => (/[,'"\d=[]/.test(inner) ? "(…)" : m))
      .replace(/\[[^\[\]\n]{1,400}\]/g, "[…]");
  } while (s !== prev);
  return s;
}

const ASSERTION = /(^|\.)(AssertionError|AssertionFailedError|ComparisonFailure|AssertionFailure|ExpectationFailed|AssertError)$/;

/**
 * Exception type, taken from the `type` attribute, else from an `Xxx: ` prefix on the
 * message, else `AssertionError` for a bare pytest `assert ...` message.
 */
export function failureType(tc: TestCase): { type?: string; message: string } {
  let message = tc.message ?? tc.details?.split(/\r?\n/).find((l) => l.trim()) ?? "(no message)";
  let type = tc.type;
  const prefix = /^([A-Za-z_][\w.$]*(?:Error|Exception|Failure|Failed)): /.exec(message);
  if (prefix && (!type || type === prefix[1])) {
    type = prefix[1];
    message = message.slice(prefix[0].length);
  } else if (!type && /^assert\b/.test(message)) {
    type = "AssertionError";
  }
  return { type, message };
}

/**
 * A failure signature: exception type plus normalized message. A failed assertion's message
 * often says only "expected 5 but was 4", which every broken assertion shares, so assertion
 * failures also carry the line the assertion is on.
 */
export function signatureOf(tc: TestCase): string {
  const { type, message } = failureType(tc);
  const base = `${type ? `${type}: ` : ""}${normalizeMessage(message)}`;
  if (!type || !ASSERTION.test(type)) return base;
  const at = extractLocations(tc.details ?? tc.message, 1)[0] ?? (tc.file && tc.line ? { file: tc.file, line: tc.line } : undefined);
  return at ? `${base} @ ${at.file}:${at.line}` : base;
}
