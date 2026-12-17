import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";

/**
 * Minimal GitHub Actions client: list workflow runs, then download a run's test-report
 * artifacts and unpack only the XML files into a local cache that the report tools can read.
 *
 * Auth: a token from GITHUB_TOKEN or GH_TOKEN (fine-grained, "Actions: read" is enough).
 * The token is only ever sent to the configured API origin; artifact downloads redirect to
 * blob storage and fetch drops the Authorization header on that cross-origin hop.
 */

export interface GitHubOptions {
  token?: string;
  apiUrl?: string;
  cacheDir?: string;
  fetch?: typeof fetch;
  /** Largest artifact zip downloaded, in bytes. */
  maxZipBytes?: number;
  /** Most XML bytes unpacked from one artifact. */
  maxUnzippedBytes?: number;
}

export interface RunInfo {
  id: number;
  name: string;
  branch: string;
  sha: string;
  event: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
  url: string;
}

export interface FetchedArtifact {
  name: string;
  dir: string;
  xmlFiles: number;
  bytes: number;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

export class GitHubActions {
  private readonly token?: string;
  private readonly api: string;
  readonly cacheDir: string;
  private readonly f: typeof fetch;
  private readonly maxZip: number;
  private readonly maxUnzipped: number;

  constructor(opts: GitHubOptions = {}) {
    this.token = opts.token;
    this.api = (opts.apiUrl ?? "https://api.github.com").replace(/\/+$/, "");
    if (!/^https:\/\//.test(this.api) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(this.api)) {
      throw new GitHubError("GITHUB_API_URL must be https");
    }
    this.cacheDir =
      opts.cacheDir ??
      path.join(process.env["XDG_CACHE_HOME"] ?? path.join(os.homedir(), ".cache"), "test-report-mcp", "github");
    this.f = opts.fetch ?? fetch;
    this.maxZip = opts.maxZipBytes ?? 200 * 1024 * 1024;
    this.maxUnzipped = opts.maxUnzippedBytes ?? 500 * 1024 * 1024;
  }

  get hasToken(): boolean {
    return Boolean(this.token);
  }

  async listRuns(repo: string, q: { branch?: string; status?: string; workflow?: string; limit?: number }): Promise<RunInfo[]> {
    checkRepo(repo);
    const params = new URLSearchParams({ per_page: String(Math.min(q.limit ?? 10, 100)) });
    if (q.branch) params.set("branch", q.branch);
    if (q.status) params.set("status", q.status);
    const base = q.workflow
      ? `/repos/${repo}/actions/workflows/${encodeURIComponent(q.workflow)}/runs`
      : `/repos/${repo}/actions/runs`;
    const body = (await this.json(`${base}?${params}`)) as { workflow_runs?: Record<string, unknown>[] };
    return (body.workflow_runs ?? []).map((r) => ({
      id: Number(r["id"]),
      name: String(r["name"] ?? ""),
      branch: String(r["head_branch"] ?? ""),
      sha: String(r["head_sha"] ?? "").slice(0, 12),
      event: String(r["event"] ?? ""),
      status: String(r["status"] ?? ""),
      conclusion: (r["conclusion"] as string | null) ?? null,
      createdAt: String(r["created_at"] ?? ""),
      url: String(r["html_url"] ?? ""),
    }));
  }

  /** Download every artifact of a run whose name matches `pattern` and unpack its XML files. */
  async fetchReports(repo: string, runId: number, pattern?: string): Promise<{ root: string; artifacts: FetchedArtifact[]; skipped: string[] }> {
    checkRepo(repo);
    if (!Number.isSafeInteger(runId) || runId <= 0) throw new GitHubError("run_id must be a positive integer");
    const body = (await this.json(`/repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`)) as {
      artifacts?: { id: number; name: string; size_in_bytes: number; expired: boolean }[];
    };
    const re = pattern ? new RegExp(pattern, "i") : /test|junit|report|result|surefire/i;
    const root = path.join(this.cacheDir, repo.replace("/", "__"), String(runId));
    const artifacts: FetchedArtifact[] = [];
    const skipped: string[] = [];
    for (const a of body.artifacts ?? []) {
      if (!re.test(a.name)) {
        skipped.push(`${a.name} (name did not match)`);
        continue;
      }
      if (a.expired) {
        skipped.push(`${a.name} (expired)`);
        continue;
      }
      if (a.size_in_bytes > this.maxZip) {
        skipped.push(`${a.name} (${a.size_in_bytes} bytes, over the download limit)`);
        continue;
      }
      const res = await this.request(`/repos/${repo}/actions/artifacts/${a.id}/zip`);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > this.maxZip) throw new GitHubError(`artifact ${a.name} is over the download limit`);
      const dir = path.join(root, safeSegment(a.name));
      const { files, bytes } = await this.unpackXml(buf, dir);
      artifacts.push({ name: a.name, dir, xmlFiles: files, bytes });
    }
    return { root, artifacts, skipped };
  }

  private async unpackXml(zip: Uint8Array, dir: string): Promise<{ files: number; bytes: number }> {
    let budget = this.maxUnzipped;
    const entries = unzipSync(zip, {
      filter: (f) => {
        if (!f.name.toLowerCase().endsWith(".xml")) return false;
        if (f.originalSize > budget) throw new GitHubError("artifact unpacks past the size limit");
        budget -= f.originalSize;
        return true;
      },
    });
    await fs.rm(dir, { recursive: true, force: true });
    let files = 0;
    let bytes = 0;
    for (const [name, data] of Object.entries(entries)) {
      const rel = name
        .split(/[\\/]+/)
        .filter((p) => p && p !== "." && p !== "..")
        .map(safeSegment)
        .join(path.sep);
      if (!rel) continue;
      const out = path.join(dir, rel);
      if (!out.startsWith(dir + path.sep)) continue; // zip-slip guard
      await fs.mkdir(path.dirname(out), { recursive: true });
      await fs.writeFile(out, data);
      files++;
      bytes += data.byteLength;
    }
    return { files, bytes };
  }

  private async json(p: string): Promise<unknown> {
    return (await this.request(p)).json();
  }

  private async request(p: string): Promise<Response> {
    if (!this.token) {
      throw new GitHubError("no GitHub token: set GITHUB_TOKEN or GH_TOKEN (Actions: read) in the server's environment");
    }
    const res = await this.f(`${this.api}${p}`, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "test-report-mcp",
      },
      redirect: "follow",
    });
    if (!res.ok) {
      const hint =
        res.status === 401
          ? "the token was rejected"
          : res.status === 403 || res.status === 404
            ? "the token cannot see this repository or run (needs Actions: read)"
            : res.status === 410
              ? "the artifact has expired"
              : `HTTP ${res.status}`;
      throw new GitHubError(`GitHub API ${p.split("?")[0]}: ${hint}`, res.status);
    }
    return res;
  }
}

function checkRepo(repo: string): void {
  if (!REPO_RE.test(repo)) throw new GitHubError(`repo must look like owner/name, got ${JSON.stringify(repo)}`);
}

const safeSegment = (s: string): string => s.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/^\.+/, "_").slice(0, 120) || "_";
