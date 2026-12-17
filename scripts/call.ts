/** Calls one tool on the server in-process and prints the text: tsx scripts/call.ts <root> <tool> <json-args> */
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../src/server.js";
import { ReportStore } from "../src/io/files.js";
const [root, tool, ...rest] = process.argv.slice(2);
const server = createServer({ store: new ReportStore([root!]) });
const [a, b] = InMemoryTransport.createLinkedPair();
await server.connect(b);
const c = new Client({ name: "demo", version: "0" });
await c.connect(a);
const res = await c.callTool({ name: tool!, arguments: JSON.parse(rest[0] ?? "{}") });
console.log((res.content as any[]).map((x) => x.text).join("\n"));
await c.close();
