import {
  ConflictError,
  DataSource,
  DataSourceError,
  FileContent,
  RateLimitError,
  RepoFile,
  toJsonText,
} from './data-source';
import { gitBlobSha } from './git-sha';

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

const API = 'https://api.github.com';
/** A request without an answer in this time fails (and is retried on the next sync). */
const TIMEOUT_MS = 30_000;
/** data/*.json are bigger. */
const RAW_TIMEOUT_MS = 120_000;
/** How long a listing or a read may still show what was there before one of our own commits. */
const STALE_MS = 2 * 60_000;
/** Attempts when someone else is committing to the branch at the same time. */
const WRITE_ATTEMPTS = 6;

/** The last commit made from here to a file. */
interface OwnWrite {
  /** null: deleted. */
  sha: string | null;
  text: string;
  /** Versions replaced by our commits (null: the file didn't exist). */
  replaced: Set<string | null>;
  at: number;
}

/**
 * Reads and writes repo files through the GitHub REST "contents" API. Made for several devices
 * using the same repo (and usually the same token) at once:
 *  - what didn't change isn't downloaded again (ETag; those answers don't use up the quota);
 *  - GitHub refuses a commit with 409 both when the file changed and when *any other* commit got
 *    in at the same moment: only the first is a conflict, the second is tried again;
 *  - when the quota runs out, nothing more is asked until GitHub's time.
 */
export class GitHubDataSource implements DataSource {
  readonly kind = 'github';
  readonly canWrite = true;

  constructor(
    private readonly cfg: GitHubConfig,
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
    private readonly wait: (ms: number) => Promise<void> = (ms) =>
      new Promise((done) => setTimeout(done, ms)),
  ) {}

  private readonly cached = new Map<string, { etag: string; text: string }>();
  private readonly own = new Map<string, OwnWrite>();
  private blockedUntil = 0;

  /** Checks the token and repository; returns the repository's full name. */
  async ping(): Promise<string> {
    const res = await this.request(`${API}/repos/${this.cfg.owner}/${this.cfg.repo}`);
    return (await res.json()).full_name;
  }

  async readJson<T>(path: string): Promise<T> {
    // "raw" returns the file itself, which also works for files over 1 MB (data/items.json).
    const res = await this.request(
      this.contentsUrl(path, true),
      { headers: { Accept: 'application/vnd.github.raw+json' } },
      RAW_TIMEOUT_MS,
    );
    return res.json();
  }

  async listJson(dir: string): Promise<RepoFile[]> {
    let files: RepoFile[] = [];
    try {
      const items: { type: string; name: string; path: string; sha: string }[] =
        await this.getCached(this.contentsUrl(dir, true), true);
      files = items
        .filter((i) => i.type === 'file' && i.name.endsWith('.json'))
        .map(({ path, sha }) => ({ path, sha }));
    } catch (e) {
      if (!(e instanceof DataSourceError && e.status === 404)) throw e;
    }
    return this.withOwnWrites(dir, files);
  }

  async readJsonWithSha<T>(path: string): Promise<FileContent<T> | null> {
    // one-off files (passwords) are asked for on every sync; characters, only when they change
    const everySync = !/^(characters|encounters|homebrew)\//.test(path);
    let file: { sha: string; text: string } | null = null;
    try {
      const meta: { sha: string; content: string } = await this.getCached(
        this.contentsUrl(path, true),
        everySync,
      );
      file = { sha: meta.sha, text: decodeBase64(meta.content) };
    } catch (e) {
      if (!(e instanceof DataSourceError && e.status === 404)) throw e;
    }
    const own = this.recentWrite(path);
    if (own?.replaced.has(file?.sha ?? null))
      file = own.sha === null ? null : { sha: own.sha, text: own.text };
    return file && { path, sha: file.sha, content: JSON.parse(file.text) };
  }

  async writeJson(
    path: string,
    content: unknown,
    sha: string | null,
    message: string,
  ): Promise<RepoFile> {
    const text = toJsonText(content);
    const body: Record<string, string> = {
      message,
      content: encodeBase64(text),
      branch: this.cfg.branch,
    };
    if (sha) body['sha'] = sha;
    const written = await this.commit(path, sha, await gitBlobSha(text), async () => {
      const res = await this.request(this.contentsUrl(path, false), {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      const out: { content: { sha: string } } = await res.json();
      return out.content.sha;
    });
    this.remember(path, sha, written, text);
    return { path, sha: written! };
  }

  async deleteFile(path: string, sha: string, message: string): Promise<void> {
    await this.commit(path, sha, null, async () => {
      try {
        await this.request(this.contentsUrl(path, false), {
          method: 'DELETE',
          body: JSON.stringify({ message, sha, branch: this.cfg.branch }),
        });
      } catch (e) {
        // 404: already gone
        if (!(e instanceof DataSourceError && e.status === 404)) throw e;
      }
      return null;
    });
    this.remember(path, sha, null, '');
  }

  /**
   * Makes a commit that takes a file from `before` to `after` (null: doesn't exist). If GitHub
   * refuses it, looks at the file: still at `before` → another commit got in at the same moment,
   * try again; already at `after` → an earlier try did reach the repo; anything else → conflict.
   */
  private async commit(
    path: string,
    before: string | null,
    after: string | null,
    send: () => Promise<string | null>,
  ): Promise<string | null> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await send();
      } catch (e) {
        // 409: the branch or the file moved; 422: creating a file that already exists.
        if (!(e instanceof DataSourceError) || (e.status !== 409 && e.status !== 422)) throw e;
        const now = await this.currentSha(path);
        if (now === after) return after;
        if (now !== before) throw new ConflictError(path);
        if (e.status === 422 || attempt >= WRITE_ATTEMPTS) throw e;
        // random, so that devices that collided don't collide again
        await this.wait(200 * attempt + Math.random() * 400 * attempt);
      }
    }
  }

  private async currentSha(path: string): Promise<string | null> {
    try {
      const res = await this.request(this.contentsUrl(path, true));
      const sha: string = (await res.json()).sha;
      const own = this.recentWrite(path);
      return own?.replaced.has(sha) ? own.sha : sha;
    } catch (e) {
      if (e instanceof DataSourceError && e.status === 404) return null;
      throw e;
    }
  }

  // -- our own commits, which GitHub may take a while to show ---------------------------------------

  private remember(path: string, before: string | null, sha: string | null, text: string): void {
    const replaced = new Set(this.recentWrite(path)?.replaced).add(before);
    replaced.delete(sha);
    this.own.set(path, { sha, text, replaced, at: Date.now() });
  }

  private recentWrite(path: string): OwnWrite | undefined {
    const own = this.own.get(path);
    if (own && Date.now() - own.at > STALE_MS) {
      this.own.delete(path);
      return undefined;
    }
    return own;
  }

  private withOwnWrites(dir: string, files: RepoFile[]): RepoFile[] {
    const shas = new Map(files.map((f) => [f.path, f.sha]));
    for (const path of [...this.own.keys()]) {
      if (path.slice(0, path.lastIndexOf('/')) !== dir) continue;
      const own = this.recentWrite(path);
      if (!own?.replaced.has(shas.get(path) ?? null)) continue;
      if (own.sha === null) shas.delete(path);
      else shas.set(path, own.sha);
    }
    return [...shas].map(([path, sha]) => ({ path, sha }));
  }

  // -- requests -------------------------------------------------------------------------------------

  /** GET of JSON; with `keep`, the answer is kept and only downloaded again when it changes. */
  private async getCached<T>(url: string, keep: boolean): Promise<T> {
    const known = this.cached.get(url);
    const res = await this.request(url, known ? { headers: { 'If-None-Match': known.etag } } : {});
    if (res.status === 304 && known) return JSON.parse(known.text);
    const text = await this.body(res);
    const etag = res.headers.get('ETag');
    if (keep && etag) this.cached.set(url, { etag, text });
    return JSON.parse(text);
  }

  /** The connection can also drop halfway through the answer. */
  private async body(res: Response): Promise<string> {
    try {
      return await res.text();
    } catch (e) {
      throw new DataSourceError(`network error (${(e as Error).message})`);
    }
  }

  private contentsUrl(path: string, withRef: boolean): string {
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const url = `${API}/repos/${this.cfg.owner}/${this.cfg.repo}/contents/${encoded}`;
    return withRef ? `${url}?ref=${encodeURIComponent(this.cfg.branch)}` : url;
  }

  private async request(
    url: string,
    init: RequestInit = {},
    timeout = TIMEOUT_MS,
  ): Promise<Response> {
    if (Date.now() < this.blockedUntil)
      throw new RateLimitError('GitHub: request limit reached', 429, this.blockedUntil);
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        ...init,
        cache: 'no-store',
        // older Android WebViews don't have it
        signal: AbortSignal.timeout?.(timeout),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.cfg.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.headers ?? {}),
        },
      });
    } catch (e) {
      throw new DataSourceError(`network error (${(e as Error).message})`);
    }
    if (!res.ok && res.status !== 304) {
      let detail = res.statusText;
      try {
        detail = (await res.json()).message ?? detail;
      } catch {
        // not JSON
      }
      const message = `GitHub ${res.status}: ${detail}`;
      const retryAt = rateLimitEnd(res, detail);
      if (retryAt) {
        this.blockedUntil = retryAt;
        throw new RateLimitError(message, res.status, retryAt);
      }
      throw new DataSourceError(message, res.status);
    }
    return res;
  }
}

/** When requests can be made again, if this answer is a quota refusal (403 is also "no access"). */
function rateLimitEnd(res: Response, detail: string): number | null {
  if (res.status !== 403 && res.status !== 429) return null;
  const after = Number(res.headers.get('Retry-After'));
  if (after > 0) return Date.now() + after * 1000;
  const reset = Number(res.headers.get('X-RateLimit-Reset'));
  if (res.headers.get('X-RateLimit-Remaining') === '0' && reset > 0)
    return Math.max(reset * 1000, Date.now()) + 1000;
  return res.status === 429 || /rate limit/i.test(detail) ? Date.now() + 60_000 : null;
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function decodeBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
