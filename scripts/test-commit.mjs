#!/usr/bin/env node
// Teste la sequence d'appels GitHub utilisee par l'app, sans l'interface.
//
//   node scripts/test-commit.mjs owner/repo                # lecture seule
//   GITHUB_TOKEN=xxx node scripts/test-commit.mjs owner/repo --push
//   GITHUB_TOKEN=xxx node scripts/test-commit.mjs owner/repo --push --log
//
// --push cree un vrai commit sur la branche par defaut du repo.

const API = 'https://api.github.com';

const [, , repoArg, ...flags] = process.argv;
const token = process.env.GITHUB_TOKEN || '';
const doPush = flags.includes('--push');
const useLog = flags.includes('--log');

if (!repoArg || !repoArg.includes('/')) {
  console.error('Usage: node scripts/test-commit.mjs owner/repo [--push] [--log]');
  process.exit(1);
}

const [owner, repo] = repoArg.split('/');
const headers = {
  Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

async function gh(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    method: init.method || 'GET',
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

function utf8ToBase64(str) {
  return Buffer.from(str, 'utf8').toString('base64');
}

const message = 'chore: activite du jour';

try {
  const info = await gh(`/repos/${owner}/${repo}`);
  const branch = info.default_branch;
  console.log(`repo      : ${info.full_name} (prive: ${info.private})`);
  console.log(`branche   : ${branch}`);
  if (token) {
    const user = await gh('/user');
    console.log(`compte    : ${user.login}`);
  }

  const ref = await gh(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
  const head = ref.object.sha;
  const parent = await gh(`/repos/${owner}/${repo}/git/commits/${head}`);
  console.log(`head      : ${head.slice(0, 7)}`);
  console.log(`tree      : ${parent.tree.sha.slice(0, 7)}`);

  if (!doPush) {
    console.log('\nLecture OK. Ajoute --push avec GITHUB_TOKEN pour ecrire.');
    process.exit(0);
  }
  if (!token) {
    console.error('\nGITHUB_TOKEN manquant.');
    process.exit(1);
  }

  if (useLog) {
    let existing = null;
    try {
      existing = await gh(`/repos/${owner}/${repo}/contents/log.md?ref=${branch}`);
    } catch (error) {
      if (!String(error.message).includes('404')) throw error;
    }
    const previous = existing
      ? Buffer.from(existing.content, 'base64').toString('utf8')
      : '# Journal\n\n';
    const line = `- ${new Date().toISOString().slice(0, 10)} — ${message}\n`;
    const body = {
      message,
      content: utf8ToBase64(previous + line),
      branch,
      ...(existing ? { sha: existing.sha } : {}),
    };
    const out = await gh(`/repos/${owner}/${repo}/contents/log.md`, {
      method: 'PUT',
      body,
    });
    console.log(`\ncommit    : ${out.commit.sha.slice(0, 7)} (log.md)`);
    console.log(`url       : ${out.commit.html_url}`);
  } else {
    const created = await gh(`/repos/${owner}/${repo}/git/commits`, {
      method: 'POST',
      body: { message, tree: parent.tree.sha, parents: [head] },
    });
    console.log(`\ncommit    : ${created.sha.slice(0, 7)} (vide)`);
    await gh(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: 'PATCH',
      body: { sha: created.sha, force: false },
    });
    console.log('branche   : deplacee');
    console.log(`url       : https://github.com/${owner}/${repo}/commit/${created.sha}`);
  }
} catch (error) {
  console.error('\nECHEC:', error.message);
  process.exit(1);
}
