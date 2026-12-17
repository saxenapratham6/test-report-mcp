#!/usr/bin/env node
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { GitHubActions } from "./io/github.js";
import { DEFAULT_LIMITS, ReportStore } from "./io/files.js";
import { createServer, VERSION } from "./server.js";

const HELP = `test-report-mcp ${VERSION}
MCP server for JUnit XML test reports (stdio).

Usage: test-report-mcp [--root DIR ...] [--max-file-mb N] [--no-github]

  --root DIR        Folder the server may read reports from. Repeatable.
                    Default: TEST_REPORT_ROOTS (colon-separated), else the current folder.
  --max-file-mb N   Largest report file read (default 64).
  --no-github       Do not register the GitHub Actions tools.

Environment:
  GITHUB_TOKEN / GH_TOKEN   Token for the GitHub tools (Actions: read).
  GITHUB_API_URL            API base for GitHub Enterprise Server.
`;

const { values } = parseArgs({
  options: {
    root: { type: "string", multiple: true },
    "max-file-mb": { type: "string" },
    "no-github": { type: "boolean" },
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
  },
});

if (values.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (values.version) {
  process.stdout.write(`${VERSION}\n`);
  process.exit(0);
}

const roots =
  values.root ?? (process.env["TEST_REPORT_ROOTS"] ? process.env["TEST_REPORT_ROOTS"].split(":").filter(Boolean) : [process.cwd()]);
const maxMb = values["max-file-mb"] ? Number(values["max-file-mb"]) : undefined;
const store = new ReportStore(roots, {
  ...DEFAULT_LIMITS,
  ...(maxMb && maxMb > 0 ? { maxFileBytes: Math.round(maxMb * 1024 * 1024) } : {}),
});
const github = values["no-github"]
  ? undefined
  : new GitHubActions({
      token: process.env["GITHUB_TOKEN"] ?? process.env["GH_TOKEN"],
      apiUrl: process.env["GITHUB_API_URL"],
    });

// Logs go to stderr: stdout carries the protocol.
await serveStdio(() => createServer({ store, github }), {
  onerror: (e) => process.stderr.write(`test-report-mcp: ${e.message}\n`),
});
