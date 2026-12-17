/** Outcome of one test case in one report. */
export type Status = "passed" | "failed" | "error" | "skipped";

/** One earlier attempt of a test that a runner retried (Surefire, pytest reruns, duplicate entries). */
export interface Attempt {
  status: Status;
  message?: string;
}

/** A source location pulled out of a failure's stack trace. */
export interface Location {
  file: string;
  line: number;
}

export interface TestCase {
  /** Stable id: `classname::name` (or `suite::name` when the classname is missing). */
  id: string;
  suite: string;
  classname: string;
  name: string;
  status: Status;
  durationSec: number;
  file?: string;
  line?: number;
  /** Failure, error or skip message (first `message` attribute, else first line of the body). */
  message?: string;
  /** Exception type, e.g. `AssertionError`. */
  type?: string;
  /** Full failure body (usually a stack trace). */
  details?: string;
  stdout?: string;
  stderr?: string;
  /** Retries before the final outcome, oldest first. Empty when the test ran once. */
  attempts: Attempt[];
  /** Report file this case came from. */
  source: string;
}

export interface Report {
  cases: TestCase[];
  /** Files that parsed. */
  sources: string[];
  /** Files that could not be parsed, with the reason. */
  warnings: string[];
}

export const isFailing = (s: Status): boolean => s === "failed" || s === "error";
