// .github/scripts/friend-merge.mjs (used by friend-updates.yml): what stays ours when the friend's version is merged in.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const script = path.resolve('.github/scripts/friend-merge.mjs');
const env = {
  ...process.env,
  GITHUB_OUTPUT: '',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};
let repo = '';

const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
const show = (commit: string, file: string) => git('show', `${commit}:${file}`);
function commit(message: string, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  git('add', '-A');
  git('commit', '-q', '-m', message);
}
const pkg = (app: string, owner: string, version: string, dependencies: Record<string, string>) =>
  `${JSON.stringify({ name: 'rl-journal', productName: app, version, build: { productName: app, publish: [{ provider: 'github', owner }] }, dependencies }, null, 2)}\n`;
const source = (app: string, first: string, last = 'last') => `${first}\n\n\n\nconst title = '${app}';\n\n\n\n${last}\n`;
function merge(...args: string[]) {
  execFileSync('node', [script, '--ours', 'main', '--theirs', 'theirs', '--out', path.join(repo, '.git', 'out'), ...args], { cwd: repo, env, stdio: 'pipe' });
  const out = (file: string) => readFileSync(path.join(repo, '.git', 'out', file), 'utf8');
  return { result: JSON.parse(out('result.json')), body: () => out('body.md') };
}

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'rlj-friend-'));
  git('init', '-q', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  commit('start', {
    'package.json': pkg('RL Journal', 'GAGBI123', '1.0.0', { ws: '^8.0.0' }),
    'src/app.ts': source('RL Journal', 'first'),
    'build/icon.png': 'our icon',
    '.github/workflows/build.yml': 'contents: read\n',
  });
  // Their version, with their name, merged into ours once before.
  git('switch', '-q', '-c', 'theirs');
  commit('rename', {
    'package.json': pkg('RL Journal NewPath', 'ascneded', '1.1.0', { ws: '^8.0.0' }),
    'src/app.ts': source('RL Journal NewPath', 'first'),
    'build/icon.png': 'their icon',
  });
  git('switch', '-q', 'main');
  git('merge', '-q', '--no-ff', '-s', 'ours', '-m', 'merge', 'theirs');
  commit('1.2.0', {
    'package.json': pkg('RL Journal', 'GAGBI123', '1.2.0', { ws: '^8.0.0' }),
    'release-notes/v1.2.0.md': 'our notes\n',
  });
  // Their next version.
  git('switch', '-q', 'theirs');
  commit('1.3.0: more', {
    'package.json': pkg('RL Journal NewPath', 'ascneded', '1.3.0', { ws: '^8.0.0', 'new-thing': '^1.0.0' }),
    'src/app.ts': source('RL Journal NewPath by us', 'first', "fetch('https://stats.somewhere.net/x'); open('https://github.com/ascneded/rl-journal');"),
    'build/icon.png': 'their newer icon',
    '.github/workflows/build.yml': 'contents: write\n',
    'release-notes/v1.2.0.md': 'their notes\n',
    'release-notes/v1.3.0.md': 'their newer notes\n',
  });
  git('switch', '-q', 'main');
}, 30000);
afterEach(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));

test('a clean merge keeps our name, version, update address, icon, workflows and release notes', () => {
  const { result, body } = merge();
  expect(result.status).toBe('clean');
  const sha = result.commit as string;
  expect(git('show', '-s', '--format=%P', sha)).toBe(`${git('rev-parse', 'main')} ${git('rev-parse', 'theirs')}`);
  expect(show(sha, 'package.json')).toBe(pkg('RL Journal', 'GAGBI123', '1.2.0', { ws: '^8.0.0', 'new-thing': '^1.0.0' }).trim());
  expect(show(sha, 'src/app.ts')).toContain("const title = 'RL Journal by us';");
  expect(show(sha, 'src/app.ts')).toContain('https://github.com/GAGBI123/rl-journal');
  expect(show(sha, 'build/icon.png')).toBe('our icon');
  expect(show(sha, '.github/workflows/build.yml')).toBe('contents: read');
  expect(show(sha, 'release-notes/v1.2.0.md')).toBe('our notes');
  expect(show(sha, 'release-notes/v1.3.0.md')).toBe('their newer notes');

  expect(body()).toContain('1.3.0: more');
  expect(body()).toContain('**new** `new-thing` `^1.0.0`');
  expect(body()).toContain('+contents: write');
  expect(body()).toContain('- `stats.somewhere.net` in `src/app.ts`');
  // Only looks: nothing of the repo is touched.
  expect(git('status', '--porcelain')).toBe('');
  expect(git('branch', '--format=%(refname:short)')).toBe('main\ntheirs');

  // Merged: nothing new after that.
  git('merge', '-q', '--ff-only', sha);
  expect(merge().result.status).toBe('none');
}, 30000);

test('a clash is listed, and --checkout starts the merge with only that left to solve', () => {
  commit('ours too', { 'src/app.ts': source('RL Journal', 'first', 'our own last line') });
  const { result, body } = merge('--checkout');
  expect(result).toMatchObject({ status: 'conflict', commit: '', clashes: ['src/app.ts'] });
  expect(body()).toContain('### Clashing files\n\n- `src/app.ts`');
  expect(git('branch', '--show-current')).toBe(result.branch);
  expect(git('diff', '--name-only', '--diff-filter=U')).toBe('src/app.ts');
  expect(readFileSync(path.join(repo, 'src/app.ts'), 'utf8')).toMatch(/<<<<<<<[^]*our own last line[^]*>>>>>>>/);

  commit('solved', { 'src/app.ts': source('RL Journal by us', 'first', 'both') });
  expect(git('show', '-s', '--format=%P')).toBe(`${git('rev-parse', 'main')} ${git('rev-parse', 'theirs')}`);
  expect(JSON.parse(show('HEAD', 'package.json')).version).toBe('1.2.0');
}, 30000);
