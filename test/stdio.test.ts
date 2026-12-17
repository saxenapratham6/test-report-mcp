import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const FIXTURES = fileURLToPath(new URL("./fixtures", import.meta.url));

describe.skipIf(!existsSync(BIN))("built binary over stdio", () => {
  it("serves tools to a real client", async () => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [BIN, "--root", FIXTURES, "--no-github"] });
    const client = new Client({ name: "stdio-test", version: "0" });
    await client.connect(transport);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("list_failures");
    expect(tools).not.toContain("github_list_runs");
    const r = await client.callTool({ name: "summarize_reports", arguments: { paths: ["**/*.xml"] } });
    expect((r.content as { text: string }[])[0]!.text).toMatch(/^\d+ tests in 8 files/);
    await client.close();
  });
});
