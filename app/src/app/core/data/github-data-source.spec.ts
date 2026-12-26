import { ConflictError, DataSourceError, RateLimitError, toJsonText } from './data-source';
import { gitBlobSha } from './git-sha';
import { GitHubDataSource } from './github-data-source';

const cfg = { token: 'tok', owner: 'me', repo: 'DnD_helper', branch: 'main' };

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function b64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

describe('GitHubDataSource', () => {
  it('reads raw JSON from the branch with the token', async () => {
    const calls: [string, RequestInit][] = [];
    const ds = new GitHubDataSource(cfg, async (url, init) => {
      calls.push([String(url), init!]);
      return reply(200, { generatedAt: 'x' });
    });
    expect(await ds.readJson('data/meta.json')).toEqual({ generatedAt: 'x' });
    expect(calls[0][0]).toBe(
      'https://api.github.com/repos/me/DnD_helper/contents/data/meta.json?ref=main',
    );
    const headers = calls[0][1].headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer tok');
    expect(headers['Accept']).toBe('application/vnd.github.raw+json');
  });

  it('decodes UTF-8 content and returns the sha', async () => {
    const ds = new GitHubDataSource(cfg, async () =>
      reply(200, { sha: 'abc', content: b64('{"name":"José"}'), encoding: 'base64' }),
    );
    expect(await ds.readJsonWithSha('characters/jose.json')).toEqual({
      path: 'characters/jose.json',
      sha: 'abc',
      content: { name: 'José' },
    });
  });

  it('returns null / [] for missing files and folders', async () => {
    const ds = new GitHubDataSource(cfg, async () => reply(404, { message: 'Not Found' }));
    expect(await ds.readJsonWithSha('characters/x.json')).toBeNull();
    expect(await ds.listJson('characters')).toEqual([]);
  });

  it('commits with the previous sha and reports conflicts', async () => {
    const bodies: Record<string, string>[] = [];
    let status = 200;
    const ds = new GitHubDataSource(cfg, async (_url, init) => {
      if (!init!.body) return reply(200, { sha: 'theirs' });
      bodies.push(JSON.parse(String(init!.body)));
      return status === 200
        ? reply(200, { content: { sha: 'new' } })
        : reply(status, { message: 'sha mismatch' });
    });
    expect(await ds.writeJson('characters/a.json', { a: 1 }, 'old', 'Save a')).toEqual({
      path: 'characters/a.json',
      sha: 'new',
    });
    expect(bodies[0]['sha']).toBe('old');
    expect(bodies[0]['branch']).toBe('main');
    expect(
      new TextDecoder().decode(Uint8Array.from(atob(bodies[0]['content']), (c) => c.charCodeAt(0))),
    ).toBe('{\n  "a": 1\n}\n');

    status = 409;
    await expect(
      ds.writeJson('characters/a.json', { a: 2 }, 'new', 'Save a'),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('turns HTTP errors into DataSourceError with the GitHub message', async () => {
    const ds = new GitHubDataSource(cfg, async () => reply(401, { message: 'Bad credentials' }));
    const err = await ds.ping().catch((e) => e);
    expect(err).toBeInstanceOf(DataSourceError);
    expect(err.status).toBe(401);
    expect(err.message).toContain('Bad credentials');
  });

  it('tries again when another device commits another file at the same moment', async () => {
    let puts = 0;
    const waits: number[] = [];
    const ds = new GitHubDataSource(
      cfg,
      async (_url, init) => {
        if (init!.method !== 'PUT') return reply(200, { sha: 'old' }); // our file didn't change
        return ++puts < 3
          ? reply(409, { message: 'is at X but expected Y' })
          : reply(200, { content: { sha: 'new' } });
      },
      async (ms) => void waits.push(ms),
    );
    expect((await ds.writeJson('characters/a.json', { a: 1 }, 'old', 'm')).sha).toBe('new');
    expect(puts).toBe(3);
    expect(waits).toHaveLength(2);
  });

  it('gives up without calling it a conflict if the branch stays busy', async () => {
    const ds = new GitHubDataSource(
      cfg,
      async (_url, init) =>
        init!.method ? reply(409, { message: 'busy' }) : reply(200, { sha: 'old' }),
      async () => undefined,
    );
    for (const send of [
      () => ds.writeJson('characters/a.json', {}, 'old', 'm'),
      () => ds.deleteFile('characters/a.json', 'old', 'm'),
    ]) {
      const e = await send().catch((x: unknown) => x);
      expect(e).toBeInstanceOf(DataSourceError);
      expect(e).not.toBeInstanceOf(ConflictError);
    }
  });

  it('accepts a refused commit whose content is already in the repo', async () => {
    const mine = await gitBlobSha(toJsonText({ a: 1 }));
    const ds = new GitHubDataSource(cfg, async (_url, init) =>
      init!.method ? reply(409, { message: 'does not match' }) : reply(200, { sha: mine }),
    );
    expect((await ds.writeJson('characters/a.json', { a: 1 }, 'old', 'm')).sha).toBe(mine);
  });

  it('does not download a listing again if it did not change', async () => {
    const etags: (string | undefined)[] = [];
    const ds = new GitHubDataSource(cfg, async (_url, init) => {
      const etag = (init!.headers as Record<string, string>)['If-None-Match'];
      etags.push(etag);
      if (etag) return new Response(null, { status: 304 });
      const items = [{ type: 'file', name: 'a.json', path: 'characters/a.json', sha: '1' }];
      return new Response(JSON.stringify(items), { status: 200, headers: { ETag: '"v1"' } });
    });
    const first = await ds.listJson('characters');
    expect(await ds.listJson('characters')).toEqual(first);
    expect(first).toEqual([{ path: 'characters/a.json', sha: '1' }]);
    expect(etags).toEqual([undefined, '"v1"']);
  });

  it('sees its own commits even if GitHub still lists the previous version', async () => {
    let listed = [{ type: 'file', name: 'a.json', path: 'characters/a.json', sha: 'old' }];
    const ds = new GitHubDataSource(cfg, async (_url, init) =>
      init!.method ? reply(200, { content: { sha: 'new' } }) : reply(200, listed),
    );
    await ds.writeJson('characters/a.json', {}, 'old', 'm');
    expect(await ds.listJson('characters')).toEqual([{ path: 'characters/a.json', sha: 'new' }]);
    // someone else's later version is not hidden
    listed = [{ ...listed[0], sha: 'theirs' }];
    expect(await ds.listJson('characters')).toEqual([{ path: 'characters/a.json', sha: 'theirs' }]);
  });

  it('stops asking when the quota runs out, until GitHub says', async () => {
    let calls = 0;
    const ds = new GitHubDataSource(cfg, async () => {
      calls++;
      return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
        status: 403,
        headers: { 'Retry-After': '90' },
      });
    });
    const e = await ds.listJson('characters').catch((x) => x);
    expect(e).toBeInstanceOf(RateLimitError);
    expect(e.retryAt).toBeGreaterThan(Date.now() + 80_000);
    await expect(ds.listJson('characters')).rejects.toBeInstanceOf(RateLimitError);
    expect(calls).toBe(1);
  });
});
