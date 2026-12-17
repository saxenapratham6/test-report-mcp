import { promises as fs } from "node:fs";
import path from "node:path";
import type { Report, TestCase } from "../model.js";
import { parseJUnit, ReportParseError } from "../parse/junit.js";

export interface Limits {
  /** Largest single report file read, in bytes. */
  maxFileBytes: number;
  /** Most report files read for one call. */
  maxFiles: number;
  /** Deepest directory level searched under a folder input. */
  maxDepth: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxFileBytes: 64 * 1024 * 1024,
  maxFiles: 5000,
  maxDepth: 12,
};

export class AccessError extends Error {}

/**
 * Reads report files, but only inside the allowed roots. Every input is resolved to a
 * real path (symlinks followed) and checked against the roots before it is opened, so a
 * model cannot talk the server into reading ~/.ssh or /etc.
 */
export class ReportStore {
  private readonly roots: string[];
  private readonly cache = new Map<string, { mtimeMs: number; size: number; cases: TestCase[] }>();

  constructor(
    roots: string[],
    readonly limits: Limits = DEFAULT_LIMITS,
  ) {
    if (roots.length === 0) throw new Error("at least one allowed root is required");
    this.roots = roots.map((r) => path.resolve(r));
  }

  get allowedRoots(): readonly string[] {
    return this.roots;
  }

  /** Adds a root at runtime (used for the GitHub artifact cache). */
  addRoot(root: string): void {
    const abs = path.resolve(root);
    if (!this.roots.includes(abs)) this.roots.push(abs);
  }

  async load(inputs: string[]): Promise<Report> {
    const files = await this.resolve(inputs);
    const report: Report = { cases: [], sources: [], warnings: [] };
    for (const file of files) {
      try {
        report.cases.push(...(await this.readOne(file)));
        report.sources.push(file);
      } catch (e) {
        if (e instanceof ReportParseError || e instanceof AccessError) {
          report.warnings.push(`${file}: ${e.message}`);
        } else throw e;
      }
    }
    if (report.sources.length === 0) {
      const why = report.warnings.length ? ` (${report.warnings.slice(0, 3).join("; ")})` : "";
      throw new AccessError(`no readable JUnit XML reports found for ${JSON.stringify(inputs)}${why}`);
    }
    return report;
  }

  /** Expand files, folders and globs into a sorted, de-duplicated list of .xml files. */
  async resolve(inputs: string[]): Promise<string[]> {
    if (inputs.length === 0) throw new AccessError("give at least one path, folder or glob");
    const out = new Set<string>();
    for (const raw of inputs) {
      const input = raw.trim();
      if (!input) continue;
      if (/[*?[]/.test(input)) {
        for (const f of await this.glob(input)) out.add(f);
        continue;
      }
      const abs = await this.checked(path.resolve(this.roots[0]!, input));
      const st = await fs.stat(abs);
      if (st.isDirectory()) {
        for (const f of await this.walk(abs, 0)) out.add(f);
      } else {
        out.add(abs);
      }
      if (out.size > this.limits.maxFiles) break;
    }
    const files = [...out].sort();
    if (files.length > this.limits.maxFiles) {
      throw new AccessError(`matched ${files.length} files; the limit is ${this.limits.maxFiles}`);
    }
    return files;
  }

  private async checked(abs: string): Promise<string> {
    let real: string;
    try {
      real = await fs.realpath(abs);
    } catch {
      throw new AccessError(`not found: ${abs}`);
    }
    if (!this.roots.some((r) => real === r || real.startsWith(r + path.sep))) {
      throw new AccessError(
        `${abs} is outside the allowed roots (${this.roots.join(", ")}). Start the server with --root to allow it.`,
      );
    }
    return real;
  }

  private async walk(dir: string, depth: number): Promise<string[]> {
    if (depth > this.limits.maxDepth) return [];
    const out: string[] = [];
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...(await this.walk(p, depth + 1)));
      else if (e.isFile() && e.name.toLowerCase().endsWith(".xml")) out.push(p);
      if (out.length > this.limits.maxFiles) break;
    }
    return out;
  }

  private async glob(pattern: string): Promise<string[]> {
    const abs = path.resolve(this.roots[0]!, pattern);
    // Walk from the longest folder prefix without wildcards.
    const parts = abs.split(path.sep);
    const firstWild = parts.findIndex((p) => /[*?[]/.test(p));
    const base = parts.slice(0, firstWild).join(path.sep) || path.sep;
    const re = globToRegExp(abs);
    const start = await this.checked(base);
    const all = await this.walkAll(start, 0);
    return all.filter((f) => re.test(f));
  }

  private async walkAll(dir: string, depth: number): Promise<string[]> {
    if (depth > this.limits.maxDepth) return [];
    const out: string[] = [];
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...(await this.walkAll(p, depth + 1)));
      else if (e.isFile()) out.push(p);
      if (out.length > this.limits.maxFiles * 4) break;
    }
    return out;
  }

  private async readOne(file: string): Promise<TestCase[]> {
    const real = await this.checked(file);
    const st = await fs.stat(real);
    if (st.size > this.limits.maxFileBytes) {
      throw new AccessError(`${st.size} bytes is over the ${this.limits.maxFileBytes}-byte limit`);
    }
    const hit = this.cache.get(real);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.cases;
    const xml = await fs.readFile(real, "utf8");
    const cases = parseJUnit(xml, path.relative(this.roots[0]!, real) || real);
    this.cache.set(real, { mtimeMs: st.mtimeMs, size: st.size, cases });
    return cases;
  }
}

/** Minimal glob: `**` spans folders, `*` and `?` stay within one segment, `[abc]` classes. */
export function globToRegExp(glob: string): RegExp {
  const sep = path.sep === "\\" ? "\\\\" : "/";
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === path.sep;
        re += slash ? `(?:.*${sep})?` : ".*";
        i += slash ? 2 : 1;
      } else re += `[^${sep}]*`;
    } else if (c === "?") re += `[^${sep}]`;
    else if (c === "[") {
      const end = glob.indexOf("]", i);
      if (end === -1) re += "\\[";
      else {
        re += `[${glob.slice(i + 1, end).replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else re += c.replace(/[.+^${}()|\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
