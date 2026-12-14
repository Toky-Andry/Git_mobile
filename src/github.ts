import { base64ToUtf8, utf8ToBase64 } from './base64';
import type { CommitMode, PushResult } from './types';

const API = 'https://api.github.com';
const LOG_FILE = 'log.md';

export class GithubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GithubError';
    this.status = status;
  }
}

function headers(token: string, nocache = false): Record<string, string> {
  const base: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (nocache) {
    base['Cache-Control'] = 'no-cache';
    base.Pragma = 'no-cache';
  }
  return base;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** La branche a bouge entre la lecture et l ecriture : il faut relire et refaire. */
function isStaleRef(error: unknown): boolean {
  if (!(error instanceof GithubError)) return false;
  if (error.status !== 409 && error.status !== 422) return false;
  return /fast forward|does not match|not a commit|Update is not/i.test(
    error.message,
  );
}

async function gh<T>(
  token: string,
  path: string,
  init: { method?: string; body?: unknown; nocache?: boolean } = {},
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: init.method ?? 'GET',
      headers: headers(token, init.nocache),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
  } catch {
    throw new GithubError(
      controller.signal.aborted
        ? 'pas de reponse apres 25 s'
        : 'reseau indisponible',
      0,
    );
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404) return null;

  if (!res.ok) {
    let detail = `${res.status}`;
    try {
      const data = await res.json();
      if (data && typeof data.message === 'string') detail = data.message;
    } catch {
      // La réponse n'est pas du JSON : on garde le code HTTP.
    }
    throw new GithubError(detail, res.status);
  }

  return (await res.json()) as T;
}

/** Accepte https://github.com/o/r, git@github.com:o/r.git, o/r, etc. */
export function parseRepoUrl(
  input: string,
): { owner: string; repo: string } | null {
  const raw = input.trim();
  if (!raw) return null;

  let path = raw;
  const scp = raw.match(/^git@[^:]+:(.+)$/);
  if (scp) path = scp[1];
  else {
    const url = raw.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i);
    if (url) path = url[1];
  }

  path = path.replace(/^\/+/, '').replace(/\.git$/, '').replace(/\/+$/, '');
  const parts = path.split('/').filter(Boolean);
  if (parts.length < 2) return null;

  const [owner, repo] = parts;
  if (!/^[A-Za-z0-9._-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) {
    return null;
  }
  return { owner, repo };
}

type RepoInfo = {
  full_name: string;
  default_branch: string;
  private: boolean;
};

export async function getRepoInfo(
  token: string,
  owner: string,
  repo: string,
): Promise<RepoInfo> {
  const data = await gh<RepoInfo>(token, `/repos/${owner}/${repo}`);
  if (!data) {
    throw new GithubError(
      `repo introuvable ou token sans accès (${owner}/${repo})`,
      404,
    );
  }
  return data;
}

export type RepoOption = {
  owner: string;
  name: string;
  fullName: string;
  branch: string;
  isPrivate: boolean;
};

type RawRepo = {
  name: string;
  full_name: string;
  default_branch: string;
  private: boolean;
  owner: { login: string };
};

/** Repos auxquels le token a acces (les 100 plus recemment modifies). */
export async function listRepos(token: string): Promise<RepoOption[]> {
  const data = await gh<RawRepo[]>(
    token,
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
  );
  if (!data) return [];
  return data.map((r) => ({
    owner: r.owner.login,
    name: r.name,
    fullName: r.full_name,
    branch: r.default_branch,
    isPrivate: r.private,
  }));
}

export async function verifyToken(token: string): Promise<string> {
  const data = await gh<{ login: string }>(token, '/user');
  if (!data) throw new GithubError('token refuse', 401);
  return data.login;
}

/**
 * Commit sans changement de fichier : le tree reste celui du parent.
 * A chaque essai on relit la branche sans cache, puis on deplace la branche.
 */
async function emptyCommit(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  message: string,
): Promise<string> {
  const refPath = `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`;
  const refsPath = `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh<{ object: { sha: string } }>(token, refPath, {
      nocache: true,
    });
    if (!ref) throw new GithubError(`branche ${branch} introuvable`, 404);

    const head = ref.object.sha;
    const parent = await gh<{ tree: { sha: string } }>(
      token,
      `/repos/${owner}/${repo}/git/commits/${head}`,
      { nocache: true },
    );
    if (!parent) throw new GithubError(`commit ${head} introuvable`, 404);

    const created = await gh<{ sha: string }>(
      token,
      `/repos/${owner}/${repo}/git/commits`,
      {
        method: 'POST',
        body: { message, tree: parent.tree.sha, parents: [head] },
      },
    );
    if (!created) throw new GithubError('commit non cree', 500);

    try {
      await gh(token, refsPath, {
        method: 'PATCH',
        body: { sha: created.sha, force: false },
      });
      return created.sha;
    } catch (error) {
      if (!isStaleRef(error)) throw error;
      await sleep(400 * (attempt + 1));
    }
  }

  throw new GithubError('le repo a change pendant l envoi, reessaie', 409);
}

/** Ajoute une ligne de date dans log.md : le commit a un vrai diff. */
async function logCommit(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  message: string,
): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await gh<{ sha: string; content: string }>(
      token,
      `/repos/${owner}/${repo}/contents/${LOG_FILE}?ref=${encodeURIComponent(branch)}`,
      { nocache: true },
    );

    const previous = existing ? base64ToUtf8(existing.content) : '# Journal\n\n';
    const line = `- ${new Date().toISOString().slice(0, 10)} — ${message}\n`;
    const body: Record<string, unknown> = {
      message,
      content: utf8ToBase64(previous + line),
      branch,
    };
    if (existing) body.sha = existing.sha;

    try {
      const result = await gh<{ commit: { sha: string } }>(
        token,
        `/repos/${owner}/${repo}/contents/${LOG_FILE}`,
        { method: 'PUT', body },
      );
      if (!result) throw new GithubError(`${LOG_FILE} non ecrit`, 500);
      return result.commit.sha;
    } catch (error) {
      if (!isStaleRef(error)) throw error;
      await sleep(400 * (attempt + 1));
    }
  }

  throw new GithubError('le repo a change pendant l envoi, reessaie', 409);
}

export async function pushCommit(
  token: string,
  target: { owner: string; repo: string; branch: string; mode: CommitMode },
  message: string,
): Promise<PushResult> {
  try {
    const sha =
      target.mode === 'log'
        ? await logCommit(token, target.owner, target.repo, target.branch, message)
        : await emptyCommit(token, target.owner, target.repo, target.branch, message);

    return {
      ok: true,
      message: `commit ${sha.slice(0, 7)} pousse`,
      commitUrl: `https://github.com/${target.owner}/${target.repo}/commit/${sha}`,
    };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (error instanceof GithubError && error.status === 403) {
      return {
        ok: false,
        message: `acces refuse, le token ne peut pas ecrire ici (${text})`,
      };
    }
    if (error instanceof GithubError && error.status === 401) {
      return { ok: false, message: 'token invalide ou expire' };
    }
    if (error instanceof GithubError && error.status === 404) {
      return { ok: false, message: `repo ou branche introuvable (${text})` };
    }
    if (error instanceof GithubError && error.status === 409) {
      return { ok: false, message: text };
    }
    return { ok: false, message: text };
  }
}
