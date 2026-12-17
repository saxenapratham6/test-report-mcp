import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ReportStore } from "../src/io/files.js";
import { createServer } from "../src/server.js";
import { GitHubActions } from "../src/io/github.js";

const FIXTURES = fileURLToPath(new URL("./fixtures", import.meta.url));

async function connect(withGitHub = false) {
  const server = createServer({ store: new ReportStore([FIXTURES]), github: withGitHub ? new GitHubActions({}) : undefined });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(a);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: (r.content as { text: string }[]).map((c) => c.text).join("\n"), data: r.structuredContent as any, isError: r.isError };
  };
  return { client, call };
}

describe("MCP server", () => {
  it("lists tools with annotations, plus the prompt and config resource", async () => {
    const { client } = await connect(true);
    const tools = (await client.listTools()).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      "compare_runs", "detect_flaky", "get_test", "github_fetch_reports", "github_list_runs", "list_failures", "slowest_tests", "summarize_reports",
    ]);
    expect(tools.find((t) => t.name === "list_failures")!.annotations?.readOnlyHint).toBe(true);
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toEqual(["triage_test_failures"]);
    const cfg = await client.readResource({ uri: "test-report://config" });
    expect(JSON.parse((cfg.contents[0] as { text: string }).text).github).toEqual({ token: false });
  });

  it("summarizes, groups and diffs real reports", async () => {
    const { call } = await connect();
    const s = await call("summarize_reports", { paths: ["surefire/head.xml"] });
    expect(s.data).toMatchObject({ total: 8, failed: 1, errors: 1, flakyInRun: 1 });
    const f = await call("list_failures", { paths: ["go/head.xml"] });
    expect(f.data.rollups).toBe(1);
    expect(f.text).toContain("cart_test.go:13");
    const c = await call("compare_runs", { base: ["jest/base.xml"], head: ["jest/head.xml"] });
    expect(c.data.newFailures.map((x: { id: string }) => x.id)).toEqual(["lineTotal::price 1000 x 1 at 10% off"]);
    expect(c.data.stillFailing).toEqual(["parseQty::garbage input"]);
    const fl = await call("detect_flaky", { runs: [["pytest/base.xml"], ["pytest/head.xml"]] });
    expect(fl.data.flaky.map((x: { id: string }) => x.id)).toEqual(["test_cart::test_price_cache_flaky"]);
    expect(fl.data.likelyRegressions.map((x: { id: string }) => x.id)).toEqual(["test_cart::test_line_total[1000-1-10-900]"]);
  });

  it("returns readable tool errors, not protocol errors", async () => {
    const { call } = await connect(true);
    const r = await call("summarize_reports", { paths: ["/etc/passwd"] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/outside the allowed roots/);
    const g = await call("github_list_runs", { repo: "o/r" });
    expect(g.isError).toBe(true);
    expect(g.text).toMatch(/GITHUB_TOKEN/);
  });
});
