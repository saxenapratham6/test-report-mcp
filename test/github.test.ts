import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { GitHubActions, GitHubError } from "../src/io/github.js";

const API = "https://api.github.com";

function fakeFetch(zip: Uint8Array, seen: { url: string; auth?: string }[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const auth = (init?.headers as Record<string, string> | undefined)?.["Authorization"];
    seen.push({ url, auth });
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/actions/runs?")) return json({ workflow_runs: [{ id: 7, name: "CI", head_branch: "main", head_sha: "abcdef1234567890", event: "push", status: "completed", conclusion: "failure", created_at: "2026-12-01T00:00:00Z", html_url: "https://github.com/o/r/actions/runs/7" }] });
    if (url.endsWith("/actions/runs/7/artifacts?per_page=100"))
      return json({ artifacts: [
        { id: 1, name: "test-results-linux", size_in_bytes: zip.byteLength, expired: false },
        { id: 2, name: "coverage-html", size_in_bytes: 10, expired: false },
        { id: 3, name: "junit-old", size_in_bytes: 10, expired: true },
      ] });
    if (url.endsWith("/actions/artifacts/1/zip")) return new Response(zip, { status: 200 });
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
}

describe("GitHubActions", () => {
  const zip = zipSync({
    "reports/TEST-a.xml": strToU8('<testsuite><testcase name="a"/></testsuite>'),
    "../../escape.xml": strToU8("<testsuite/>"),
    "readme.txt": strToU8("not a report"),
  });

  it("lists runs and unpacks only XML, without escaping the cache folder", async () => {
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "trm-gh-"));
    const seen: { url: string; auth?: string }[] = [];
    const gh = new GitHubActions({ token: "t0k", cacheDir, fetch: fakeFetch(zip, seen) });
    const runs = await gh.listRuns("o/r", { branch: "main", limit: 5 });
    expect(runs[0]).toMatchObject({ id: 7, conclusion: "failure", sha: "abcdef123456" });

    const res = await gh.fetchReports("o/r", 7);
    expect(res.artifacts).toHaveLength(1);
    expect(res.artifacts[0]!.xmlFiles).toBe(2);
    expect(res.skipped.join(" ")).toMatch(/coverage-html.*junit-old \(expired\)/);
    const dir = res.artifacts[0]!.dir;
    expect(readdirSync(dir).sort()).toEqual(["escape.xml", "reports"]);
    expect(existsSync(path.join(cacheDir, "..", "escape.xml"))).toBe(false);
    expect(seen.every((s) => s.url.startsWith(API) && s.auth === "Bearer t0k")).toBe(true);
  });

  it("explains a missing token instead of calling GitHub", async () => {
    const seen: { url: string }[] = [];
    const gh = new GitHubActions({ fetch: fakeFetch(zip, seen) });
    await expect(gh.listRuns("o/r", {})).rejects.toThrow(/set GITHUB_TOKEN/);
    expect(seen).toHaveLength(0);
  });

  it("validates input before any request", async () => {
    const gh = new GitHubActions({ token: "t" });
    await expect(gh.listRuns("../etc", {})).rejects.toThrow(GitHubError);
    await expect(gh.fetchReports("o/r", -1)).rejects.toThrow(/positive integer/);
    expect(() => new GitHubActions({ apiUrl: "http://evil.example" })).toThrow(/https/);
  });

  it("turns HTTP errors into actionable messages", async () => {
    const gh = new GitHubActions({ token: "t", fetch: (async () => new Response("", { status: 404 })) as typeof fetch });
    await expect(gh.listRuns("o/r", {})).rejects.toThrow(/needs Actions: read/);
  });
});
