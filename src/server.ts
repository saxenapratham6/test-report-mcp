import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  compareRuns,
  detectFlaky,
  findTests,
  groupFailures,
  slowest,
  summarize,
  type Comparison,
  type FailureGroup,
  type Summary,
} from "./analyze/index.js";
import { GitHubActions, GitHubError } from "./io/github.js";
import { AccessError, ReportStore } from "./io/files.js";
import { isFailing } from "./model.js";
import { truncate } from "./parse/junit.js";
import { extractLocations } from "./parse/stack.js";

export const VERSION = "0.1.0";

export interface ServerOptions {
  store: ReportStore;
  github?: GitHubActions;
}

const paths = z
  .array(z.string().min(1))
  .min(1)
  .describe("Report files, folders (searched for *.xml) or globs such as 'build/test-results/**/*.xml'. Relative paths resolve against the first allowed root.");

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

const ok = (text: string, data: object): ToolResult => ({
  content: [{ type: "text", text }],
  structuredContent: data as Record<string, unknown>,
});

/** Expected failures (bad path, no token) go back to the model as tool errors it can act on. */
async function guard(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AccessError || e instanceof GitHubError) {
      return { content: [{ type: "text", text: `Error: ${e.message}` }], isError: true };
    }
    throw e;
  }
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export function createServer({ store, github }: ServerOptions): McpServer {
  const server = new McpServer(
    { name: "test-report-mcp", version: VERSION },
    {
      instructions:
        "Reads JUnit XML test reports (pytest, Jest, Vitest, Go, Maven/Gradle, .NET with a JUnit logger, and more). " +
        "Start with summarize_reports, then list_failures to see failures grouped by root cause with file:line, " +
        "then get_test for one test's full trace. Use compare_runs to separate new failures from old ones, " +
        "and detect_flaky across several runs before calling a failure flaky.",
    },
  );

  server.registerTool(
    "summarize_reports",
    {
      title: "Summarize test reports",
      description: "Totals (passed, failed, errors, skipped, passed-after-retry), pass rate, duration and the suites with the most failures.",
      inputSchema: z.object({ paths }),
      annotations: READ_ONLY,
    },
    async ({ paths: p }) =>
      guard(async () => {
        const s = summarize(await store.load(p));
        return ok(renderSummary(s), s);
      }),
  );

  server.registerTool(
    "list_failures",
    {
      title: "List failures grouped by root cause",
      description:
        "Failing tests grouped by failure signature (exception type plus message with numbers, ids, paths and quoted values masked), largest group first, with the source locations most of the group's stack traces point to.",
      inputSchema: z.object({
        paths,
        limit: z.number().int().min(1).max(200).default(20).describe("Most groups returned."),
        tests_per_group: z.number().int().min(1).max(100).default(10),
      }),
      annotations: READ_ONLY,
    },
    async ({ paths: p, limit, tests_per_group }) =>
      guard(async () => {
        const r = groupFailures(await store.load(p), { limit, testsPerGroup: tests_per_group });
        return ok(renderGroups(r.totalFailing, r.groups, r.rollups), r);
      }),
  );

  server.registerTool(
    "get_test",
    {
      title: "Get one test's details",
      description: "Full detail for tests whose id (classname::name) equals or contains the query: status, message, stack trace, source locations, retries and captured output. Failing matches come first.",
      inputSchema: z.object({
        paths,
        query: z.string().min(1).describe("Exact test id, or part of it."),
        max_chars: z.number().int().min(200).max(50_000).default(4000).describe("Cap on each long text field."),
        limit: z.number().int().min(1).max(20).default(3),
      }),
      annotations: READ_ONLY,
    },
    async ({ paths: p, query, max_chars, limit }) =>
      guard(async () => {
        const hits = findTests(await store.load(p), query, limit);
        if (hits.length === 0) return ok(`No test id contains ${JSON.stringify(query)}.`, { tests: [] });
        const tests = hits.map((t) => ({
          id: t.id,
          status: t.status,
          durationSec: t.durationSec,
          file: t.file,
          line: t.line,
          type: t.type,
          message: t.message,
          locations: extractLocations(t.details ?? t.message),
          attempts: t.attempts,
          details: t.details && truncate(t.details, max_chars),
          stdout: t.stdout && truncate(t.stdout, max_chars),
          stderr: t.stderr && truncate(t.stderr, max_chars),
          source: t.source,
        }));
        return ok(tests.map(renderTest).join("\n\n---\n\n"), { tests });
      }),
  );

  server.registerTool(
    "compare_runs",
    {
      title: "Compare two runs",
      description: "Diff a base run (e.g. main) against a head run (e.g. a PR): new failures, fixed tests, failures present in both, added and removed tests, and tests at least 2x and 1s slower.",
      inputSchema: z.object({
        base: paths.describe("Reports of the base run."),
        head: paths.describe("Reports of the head run."),
        limit: z.number().int().min(1).max(500).default(50),
      }),
      annotations: READ_ONLY,
    },
    async ({ base, head, limit }) =>
      guard(async () => {
        const c = compareRuns(await store.load(base), await store.load(head), limit);
        return ok(renderComparison(c), c);
      }),
  );

  server.registerTool(
    "detect_flaky",
    {
      title: "Detect flaky tests",
      description:
        "Find tests that both pass and fail. Give one entry per run, oldest first. A test that passes, then fails in every later run, is reported as a likely regression instead. With a single run, only tests that passed after a retry are reported.",
      inputSchema: z.object({
        runs: z.array(paths).min(1).max(200).describe("One list of report paths per run, oldest first."),
        limit: z.number().int().min(1).max(500).default(50),
      }),
      annotations: READ_ONLY,
    },
    async ({ runs, limit }) =>
      guard(async () => {
        const reports = [];
        for (const r of runs) reports.push(await store.load(r));
        const res = detectFlaky(reports, limit);
        return ok(renderFlaky(res, runs.length), res);
      }),
  );

  server.registerTool(
    "slowest_tests",
    {
      title: "Slowest tests",
      description: "The longest-running tests, with status.",
      inputSchema: z.object({ paths, limit: z.number().int().min(1).max(200).default(10) }),
      annotations: READ_ONLY,
    },
    async ({ paths: p, limit }) =>
      guard(async () => {
        const report = await store.load(p);
        const rows = slowest(report, limit);
        const many = report.sources.length > 1;
        const text = rows
          .map((r, i) => `${i + 1}. ${r.durationSec.toFixed(2)}s  ${r.id}${r.status === "passed" ? "" : ` (${r.status})`}${many ? `  [${r.source}]` : ""}`)
          .join("\n");
        return ok(text || "No tests found.", { tests: rows });
      }),
  );

  if (github) {
    server.registerTool(
      "github_list_runs",
      {
        title: "List GitHub Actions runs",
        description: "Recent workflow runs of a repository, newest first. Needs GITHUB_TOKEN or GH_TOKEN with Actions: read.",
        inputSchema: z.object({
          repo: z.string().describe("owner/name"),
          branch: z.string().optional(),
          status: z.enum(["completed", "failure", "success", "in_progress", "queued"]).optional(),
          workflow: z.string().optional().describe("Workflow file name (ci.yml) or id."),
          limit: z.number().int().min(1).max(100).default(10),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      },
      async ({ repo, branch, status, workflow, limit }) =>
        guard(async () => {
          const runs = await github.listRuns(repo, { branch, status, workflow, limit });
          const text = runs
            .map((r) => `${r.id}  ${r.conclusion ?? r.status}  ${r.name}  ${r.branch}@${r.sha}  ${r.createdAt}`)
            .join("\n");
          return ok(text || "No runs found.", { runs });
        }),
    );

    server.registerTool(
      "github_fetch_reports",
      {
        title: "Download a run's test reports",
        description:
          "Download a workflow run's test-report artifacts and unpack their XML files into a local cache. Returns a folder to pass as `paths` to the other tools. Artifacts are matched by name (default: names containing test, junit, report, result or surefire).",
        inputSchema: z.object({
          repo: z.string().describe("owner/name"),
          run_id: z.number().int().positive(),
          artifact_pattern: z.string().max(200).optional().describe("Case-insensitive regular expression on artifact names."),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      },
      async ({ repo, run_id, artifact_pattern }) =>
        guard(async () => {
          const res = await github.fetchReports(repo, run_id, artifact_pattern);
          store.addRoot(github.cacheDir);
          const lines = res.artifacts.map((a) => `- ${a.name}: ${a.xmlFiles} XML files`);
          if (res.skipped.length) lines.push(`Skipped: ${res.skipped.join("; ")}`);
          const text = res.artifacts.length
            ? `Saved to ${res.root}\n${lines.join("\n")}\nPass "${res.root}" as paths to summarize_reports or list_failures.`
            : `No matching artifacts in run ${run_id}. ${lines.join(" ")}`;
          return ok(text, res);
        }),
    );
  }

  server.registerPrompt(
    "triage_test_failures",
    {
      title: "Triage test failures",
      description: "Walk through a failing test run: what broke, the likely cause, and the smallest fix.",
      argsSchema: z.object({ paths: z.string().describe("Comma-separated report paths or a folder.") }),
    },
    ({ paths: p }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              `Triage the test reports at ${p}.\n` +
              "1. Call summarize_reports, then list_failures.\n" +
              "2. For the largest failure group, call get_test on one test and open the top source location.\n" +
              "3. Say whether each group looks like a product bug, a test bug, an environment problem or a flake, with the evidence.\n" +
              "4. Propose the smallest fix for the largest group first.",
          },
        },
      ],
    }),
  );

  server.registerResource(
    "config",
    "test-report://config",
    { title: "Server configuration", description: "Allowed roots and whether GitHub access is set up.", mimeType: "application/json" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            { version: VERSION, roots: store.allowedRoots, limits: store.limits, github: github ? { token: github.hasToken } : null },
            null,
            2,
          ),
        },
      ],
    }),
  );

  return server;
}

// ---------- text rendering: short, scannable, and cheap in tokens ----------

function renderSummary(s: Summary): string {
  const head =
    `${s.total} tests in ${s.files} file${s.files === 1 ? "" : "s"}: ${s.passed} passed, ${s.failed} failed, ` +
    `${s.errors} error${s.errors === 1 ? "" : "s"}, ${s.skipped} skipped` +
    (s.flakyInRun ? ` (${s.flakyInRun} passed only after a retry)` : "") +
    `. Pass rate ${(s.passRate * 100).toFixed(1)}%. Total test time ${s.durationSec.toFixed(1)}s.`;
  const suites = s.suites
    .filter((x) => x.failing > 0)
    .map((x) => `- ${x.name}: ${x.failing}/${x.total} failing`)
    .join("\n");
  const warn = s.warnings.length ? `\nSkipped files:\n${s.warnings.map((w) => `- ${w}`).join("\n")}` : "";
  return `${head}${suites ? `\nSuites with failures:\n${suites}` : ""}${warn}`;
}

function renderGroups(total: number, groups: FailureGroup[], rollups = 0): string {
  if (total === 0) return "No failing tests.";
  const body = groups
    .map((g, i) => {
      const where = g.locations.length ? `\n   at ${g.locations.slice(0, 3).map((l) => `${l.file}:${l.line}`).join(", ")}` : "";
      const more = g.count > g.tests.length ? ` (+${g.count - g.tests.length} more)` : "";
      const head = `${g.type ? `${g.type}: ` : ""}${g.example}`;
      return `${i + 1}. [${g.count}] ${head}${where}\n   tests: ${g.tests.join(", ")}${more}`;
    })
    .join("\n");
  const note = rollups ? ` (${rollups} parent test${rollups === 1 ? "" : "s"} that only failed because a subtest failed left out)` : "";
  return `${total} failing tests in ${groups.length} group${groups.length === 1 ? "" : "s"}${note}:\n${body}`;
}

function renderTest(t: {
  id: string;
  status: string;
  durationSec: number;
  message?: string;
  type?: string;
  locations: { file: string; line: number }[];
  attempts: { status: string; message?: string }[];
  details?: string;
  stdout?: string;
  stderr?: string;
  source: string;
}): string {
  const lines = [`${t.id}: ${t.status} in ${t.durationSec.toFixed(3)}s (${t.source})`];
  if (t.type || t.message) lines.push(`${t.type ? `${t.type}: ` : ""}${t.message ?? ""}`);
  if (t.locations.length) lines.push(`Locations: ${t.locations.map((l) => `${l.file}:${l.line}`).join(", ")}`);
  if (t.attempts.length) lines.push(`Earlier attempts: ${t.attempts.map((a) => a.status).join(", ")}`);
  if (t.details && t.details !== t.message) lines.push("```", t.details, "```");
  if (t.stderr) lines.push("stderr:", "```", t.stderr, "```");
  if (t.stdout && isFailing(t.status as never)) lines.push("stdout:", "```", t.stdout, "```");
  return lines.join("\n");
}

function renderComparison(c: Comparison): string {
  const out = [
    `Base: ${c.base.failing} failing of ${c.base.total}. Head: ${c.head.failing} failing of ${c.head.total}.`,
    `New failures: ${c.newFailures.length}. Fixed: ${c.fixed.length}. Still failing: ${c.stillFailing.length}. Added tests: ${c.addedTests}. Removed: ${c.removedTests.length}.`,
  ];
  if (c.newFailures.length)
    out.push("New failures:", ...c.newFailures.map((f) => `- ${f.id}${f.wasStatus === "absent" ? " (new test)" : ""}: ${f.message ?? ""}`));
  if (c.fixed.length) out.push("Fixed:", ...c.fixed.map((f) => `- ${f}`));
  if (c.stillFailing.length) out.push("Still failing:", ...c.stillFailing.map((f) => `- ${f}`));
  if (c.removedTests.length) out.push("Removed:", ...c.removedTests.map((f) => `- ${f}`));
  if (c.slower.length) out.push("Slower:", ...c.slower.map((s) => `- ${s.id}: ${s.baseSec}s -> ${s.headSec}s`));
  return out.join("\n");
}

function renderFlaky(res: ReturnType<typeof detectFlaky>, runs: number): string {
  const out: string[] = [];
  if (res.flaky.length === 0) out.push(`No flaky tests across ${runs} run${runs === 1 ? "" : "s"}.`);
  else {
    out.push(`${res.flaky.length} flaky test${res.flaky.length === 1 ? "" : "s"} across ${runs} run${runs === 1 ? "" : "s"} (P pass, F fail, f pass after retry, . absent):`);
    for (const f of res.flaky)
      out.push(`- ${f.id}  ${f.pattern}  flip rate ${f.flipRate}  [${f.evidence}]${f.lastMessage ? `  ${f.lastMessage}` : ""}`);
  }
  if (res.likelyRegressions.length) {
    out.push("Likely regressions (passed, then failed every run after):");
    for (const r of res.likelyRegressions) out.push(`- ${r.id} (first failed in run ${r.firstFailingRun + 1})`);
  }
  return out.join("\n");
}
