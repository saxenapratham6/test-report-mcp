# test-report-mcp

**Your test runner already writes JUnit XML. This MCP server lets Claude, Cursor or any MCP client read it like an engineer would: failures grouped by cause, the line that raised, what is new since the last green run, and which tests are flaky.**

![test-report-mcp summarizing a pytest run and grouping its 63 failures](docs/demo.gif)

On a benchmark of 27 test runs with injected bugs (Python and Java), the server's answer was **19x to 85x smaller than the raw XML**, it put the buggy file in the top 3 locations for **6 of 6 crash bugs**, and it never merged two bugs into one group unless both bugs broke the same assertion. [Full results](#results).

## Quick start

```sh
# Claude Code
claude mcp add test-report -- npx -y test-report-mcp --root .
```

```jsonc
// Claude Desktop, Cursor and other clients
{
  "mcpServers": {
    "test-report": { "command": "npx", "args": ["-y", "test-report-mcp", "--root", "/path/to/repo"] }
  }
}
```

Then ask: *"Why is CI red?"*, *"Which of these failures are new since main?"*, *"Is `test_checkout` flaky?"*

From a clone, without npm: `npm ci && npm run build && node dist/index.js --root .`

## What it reads

Any runner that writes JUnit XML. Tested against real output from **pytest** (with `pytest-rerunfailures`), **Jest** (`jest-junit`), **Go** (`gotestsum`) and **Maven Surefire** (with `rerunFailingTestsCount`). Gradle, Vitest, .NET loggers, PHPUnit and Cargo nextest write the same format.

It understands the parts of the format that vary by runner: Surefire's `flakyFailure`/`rerunFailure` elements, pytest reruns written as repeated `<testcase>` entries, Go parent tests that only fail because a subtest did, and messages that say just `Failed` with the real text in the body.

## Tools

| Tool | What it answers |
|---|---|
| `summarize_reports` | Pass/fail/skip counts, pass rate, suites with failures, tests that passed only on retry |
| `list_failures` | Failing tests grouped by cause, largest first, with the source lines the stack traces point to |
| `get_test` | One test's message, trace, stdout and stderr, with a size cap |
| `compare_runs` | New failures, fixed tests, still failing, added and removed tests, tests that got 2x slower |
| `detect_flaky` | Tests that both passed and failed across runs, with the pattern (`PFPPF`), told apart from real regressions (`PPPFF`) |
| `slowest_tests` | The slowest tests and where they came from |
| `github_list_runs`, `github_fetch_reports` | Recent GitHub Actions runs, and their JUnit XML artifacts, downloaded and cached (needs `GITHUB_TOKEN` with Actions: read) |

There is also a `triage_test_failures` prompt that walks the model through these in order.

## How grouping works

Each failure gets a signature: the exception type plus its message with the parts that change from test to test masked (numbers, hex ids, UUIDs, timestamps, temp paths, quoted values, argument lists, pytest's diff output, JUnit 5 assertion labels). A failed assertion's message often reads like every other failed assertion (`expected: <5> but was: <4>`), so for assertion failures the signature also includes the line of the assertion.

Locations come from the stack traces of every test in a group, innermost frame first, with standard library, test framework and dependency frames dropped. The most common locations are listed first.

## Results

`npm run bench` copies a small shop library written for this benchmark (Python: 178 tests, Java: 157 tests), injects one or two hand-written bugs, runs pytest or Maven, and scores `list_failures` against the bugs it injected. 18 bugs, 27 runs. Two kinds of bug: **crash** (the code throws) and **wrong value** (the code returns a wrong number, and an assertion catches it).

**Grouping.** Grouping by raw message gives almost one group per test. Grouping by exception type alone gives few groups but merges different bugs. test-report-mcp sits between them:

| Runs | Bugs | Failing tests | Groups by raw message | Groups by exception type | Groups by test-report-mcp | Groups mixing two bugs (type / ours) |
|---|---:|---:|---:|---:|---:|---:|
| Python, one bug (10) | 10 | 126 | 125 | 10 | 30 | 0 / 0 |
| Python, two bugs (5) | 10 | 124 | 123 | 8 | 27 | 2 / 2 |
| Java, one bug (8) | 8 | 180 | 99 | 9 | 26 | 0 / 0 |
| Java, two bugs (4) | 8 | 164 | 87 | 7 | 24 | 1 / 1 |

The 3 mixed groups are all the same case: an end-to-end assertion on an order's total, which either bug breaks. No signature can split those, because the failure is the same.

**Localization and size:**

| Runs | Crash bugs: buggy file in top 3 | Exact line | Within 3 lines | Wrong-value bugs: buggy file in top 3 | Output vs raw XML |
|---|---:|---:|---:|---:|---:|
| Python, one bug | 3/3 | 1/3 | 2/3 | 0/7 | 26x smaller |
| Python, two bugs | 3/3 | 1/3 | 2/3 | 0/7 | 19x smaller |
| Java, one bug | 3/3 | 2/3 | 2/3 | 0/5 | 85x smaller |
| Java, two bugs | 3/3 | 2/3 | 2/3 | 0/5 | 78x smaller |

The limit is clear: **a wrong-value bug leaves no trace of itself in a stack trace.** The trace ends at the assertion in the test, so that is the line the server reports. It names the function that returned the wrong value (`where 133 = tax_for_line(...)`), which is where a person or a model starts reading, but finding the line needs the code, not the report. When a crash is raised a few lines away from the bug (a typo in a lookup table, a regex compiled at import time), the server finds the file but not the line.

Per-run results are in [bench/results.md](bench/results.md). The corpus is small and was written for this benchmark, so read these as a check that the design does what it claims, not as numbers about large codebases. The [technical report](paper/test-report-mcp.pdf) has the method and the discussion.

## Security

- The server reads only inside the folders given with `--root` (or `TEST_REPORT_ROOTS`, default: the working directory). Paths are resolved through symlinks before the check.
- File size, file count and folder depth are capped. XML with a `DOCTYPE` declaring entities is rejected.
- GitHub artifacts are size-checked before and after unzipping, only `.xml` entries are written, and entry paths cannot escape the cache folder. The token is only sent to the GitHub API host.
- Every tool is read-only and marked so in its annotations.

## Options

| Flag | Default | |
|---|---|---|
| `--root <dir>` (repeatable) | working directory | Folders the server may read |
| `--max-file-mb <n>` | 64 | Largest report it will parse |
| `--no-github` | | Hide the GitHub tools even when a token is set |

Environment: `TEST_REPORT_ROOTS`, `GITHUB_TOKEN` or `GH_TOKEN`, `GITHUB_API_URL` (GitHub Enterprise).

## Development

```sh
npm ci
npm test              # 47 tests, including end-to-end over stdio
BENCH_PYTHON=python3 npm run bench   # needs pytest, and Maven with JDK 17
npm run demo -- <root> list_failures '{"paths":["."]}'   # call any tool without a client
scripts/make-fixtures.sh   # regenerate test fixtures from real runners
```

## License

MIT
