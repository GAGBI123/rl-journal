// Merges the main branch of ascneded/rl-journal ("RL Journal NewPath") with ours and describes what changed.
// Used by .github/workflows/friend-updates.yml. Nothing of theirs is run here: it's git commands and text only.
//
// Usage: node .github/scripts/friend-merge.mjs [--ours HEAD] [--theirs refs/friend/main] [--out .tmp/friend]
//   Writes <out>/result.json (status none / clean / conflict, the merge commit) and <out>/body.md (the text for the
//   pull request or issue). No branch or file of the repo is touched.
//   --checkout: also starts the merge here on a new branch friend/<commit>, with the clashes left to solve by hand.
//
// How: both what we merged last time and their new version first get our name, version, update address, icon, workflow
// files and release notes. So those never clash, and what's left to merge is only what they really changed.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const THEIR_REPO = 'ascneded/rl-journal';
const NAMES = [
  ['RL Journal NewPath', 'RL Journal'],
  [THEIR_REPO, 'GAGBI123/rl-journal'],
];
const RENAME_IN = ['src', 'scripts', 'tests', 'README.md'];
/** Always ours. Workflow files too: they can get write access to this repo, so changes to them are only described. */
const KEEP = [/^\.github\//, /^(build|assets)\/icon\.\w+$/];
/** What makes package.json ours: the name, the version and where updates come from. */
const IDENTITY = [
  'name', 'productName', 'version', 'author', 'homepage', 'repository', 'desktopName',
  'build.appId', 'build.productName', 'build.publish', 'build.win.executableName', 'build.win.icon',
  'build.nsis.shortcutName', 'build.nsis.artifactName', 'build.linux.executableName', 'build.linux.icon',
  'build.linux.artifactName', 'build.linux.maintainer', 'build.linux.desktop', 'build.appImage.artifactName',
];
const DEPENDENCIES = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides'];
const BODY_LIMIT = 60000; // GitHub takes 65536 characters

// ---------------------------------------------------------------- git

const options = { maxBuffer: 1 << 29 };
const raw = (args, input, env) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { ...options, input, env: { ...process.env, ...env } });
const git = (...args) => raw(args).toString('utf8').trim();
const lines = (text) => text.split('\n').filter(Boolean);
/** Like git(), but '' when git finds nothing (git grep exits with 1). */
function find(...args) {
  const r = spawnSync('git', args, options);
  if (r.status > 1) throw new Error(r.stderr.toString());
  return r.stdout.toString('utf8');
}
/** path -> { mode, id } of every file in a commit. */
function files(commit) {
  const map = new Map();
  for (const line of raw(['ls-tree', '-r', '-z', commit]).toString('utf8').split('\0').filter(Boolean)) {
    const [info, file] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)];
    const [mode, , id] = info.split(' ');
    map.set(file, { mode, id });
  }
  return map;
}
const read = (id) => raw(['cat-file', 'blob', id]);
const save = (content) => raw(['hash-object', '-w', '--stdin'], content).toString().trim();
function writeTree(map) {
  const dir = mkdtempSync(path.join(tmpdir(), 'friend-merge-'));
  try {
    const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
    raw(['update-index', '-z', '--index-info'], [...map].map(([file, f]) => `${f.mode} ${f.id}\t${file}\0`).join(''), env);
    return raw(['write-tree'], undefined, env).toString().trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const commitTree = (tree, message, ...parents) => git('commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', message);

// ---------------------------------------------------------------- ours stays ours

const json = (map, file) => {
  try {
    return JSON.parse(read(map.get(file).id).toString('utf8'));
  } catch {
    return null;
  }
};
const at = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);
function copyKey(from, to, key) {
  const parts = key.split('.');
  const last = parts.pop();
  const parent = parts.length ? at(to, parts.join('.')) : to;
  if (!parent || typeof parent !== 'object') return;
  const value = at(from, key);
  if (value === undefined) delete parent[last];
  else parent[last] = value;
}

function keepOurs(map, ours) {
  const kept = (file) => KEEP.some((k) => k.test(file)) || (file.startsWith('release-notes/') && ours.has(file));
  for (const file of [...map.keys()]) if (kept(file)) map.delete(file);
  for (const [file, f] of ours) if (kept(file)) map.set(file, f);
  return map;
}

/** Their commit as if it was made in our repo: our name, version, update address, icon, workflows, release notes. */
function asOurs(commit, ours) {
  const map = keepOurs(files(commit), ours);
  const named = find('grep', '-l', '-z', '-I', '-F', ...NAMES.flatMap(([from]) => ['-e', from]), commit, '--', ...RENAME_IN);
  for (const hit of named.split('\0').filter(Boolean)) {
    const file = hit.slice(commit.length + 1);
    // latin1 keeps every byte as it is
    const text = NAMES.reduce((t, [from, to]) => t.replaceAll(from, to), read(map.get(file).id).toString('latin1'));
    map.set(file, { ...map.get(file), id: save(Buffer.from(text, 'latin1')) });
  }
  for (const file of ['package.json', 'package-lock.json']) {
    const [mine, pkg] = [json(ours, file), json(map, file)];
    if (!mine || !pkg) continue;
    if (file === 'package.json') for (const key of IDENTITY) copyKey(mine, pkg, key);
    else {
      for (const key of ['name', 'version']) {
        copyKey(mine, pkg, key);
        if (pkg.packages?.['']) copyKey(mine.packages[''], pkg.packages[''], key);
      }
    }
    map.set(file, { ...map.get(file), id: save(`${JSON.stringify(pkg, null, 2)}\n`) });
  }
  return commitTree(writeTree(map), `${commit} as ours`);
}

function merge(base, ours, theirs) {
  const r = spawnSync('git', ['merge-tree', '--write-tree', '--messages', '-z', `--merge-base=${base}`, ours, theirs], options);
  if (r.status !== 0 && r.status !== 1) throw new Error(`git merge-tree: ${r.stderr}`);
  const parts = r.stdout.toString('utf8').split('\0');
  const tree = parts.shift().trim();
  const stages = [];
  while (parts.length && parts[0]) stages.push(parts.shift());
  parts.shift();
  const messages = [];
  while (parts.length > 1) {
    const count = Number(parts.shift());
    parts.splice(0, count);
    const [type, message] = parts.splice(0, 2);
    if (type?.startsWith('CONFLICT')) messages.push(message.trim());
  }
  return { tree, stages, messages, clean: r.status === 0, clashes: [...new Set(stages.map((s) => s.slice(s.indexOf('\t') + 1)))] };
}

// ---------------------------------------------------------------- what changed (their text: always shown as code)

const code = (text) => `\`${String(text).replace(/[`\r\n]/g, ' ').trim() || ' '}\``;
const list = (items) => items.map((i) => `- ${i}`).join('\n');
function block(text, lang = '') {
  const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((t) => t.length + 1)));
  return `${fence}${lang}\n${text}\n${fence}`;
}
const cut = (text, max) => (text.length > max ? `${text.slice(0, max)}\n… (cut)` : text);
const details = (title, text) => `<details><summary>${title}</summary>\n\n${text}\n\n</details>`;

function dependencyChanges(before, after) {
  const out = [];
  for (const kind of DEPENDENCIES) {
    const [a, b] = [before?.[kind] ?? {}, after?.[kind] ?? {}];
    for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const [from, to] = [a[name], b[name]].map((v) => (v === undefined || typeof v === 'string' ? v : JSON.stringify(v)));
      if (from === to) continue;
      const what = from === undefined ? `**new** ${code(name)} ${code(to)}` : to === undefined ? `removed ${code(name)}` : `${code(name)} ${code(from)} → ${code(to)}`;
      out.push(`${what} (${kind})`);
    }
  }
  return out;
}
/** Packages in the lock file that don't come from npm or that run a script when they're installed. */
function lockWarnings(before, after) {
  const out = [];
  for (const [name, p] of Object.entries(after?.packages ?? {})) {
    const old = before?.packages?.[name];
    if (!name || (old && old.resolved === p.resolved && old.hasInstallScript === p.hasInstallScript)) continue;
    if (p.resolved && !p.resolved.startsWith('https://registry.npmjs.org/')) out.push(`${code(name)} comes from ${code(p.resolved)}, not from npm`);
    if (p.hasInstallScript) out.push(`${code(name)} ${code(p.version)} runs a script when it's installed`);
  }
  return out;
}
/** Changed keys of package.json other than dependencies, one level into "scripts" and "build". */
function packageChanges(before, after) {
  const flat = (pkg) => {
    const out = new Map();
    for (const [key, value] of Object.entries(pkg ?? {})) {
      if (DEPENDENCIES.includes(key)) continue;
      if (value && typeof value === 'object' && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) out.set(`${key}.${k}`, JSON.stringify(v));
      else out.set(key, JSON.stringify(value));
    }
    return out;
  };
  const [a, b] = [flat(before), flat(after)];
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).map((k) => `${code(k)}: ${b.has(k) ? code(cut(b.get(k), 200)) : 'removed'}`);
}

const ADDRESS = /\b(?:https?|wss?|ftp):\/\/([^\s'"`<>)\\/]+)|['"`]((?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|gg|app|co|me|xyz|tv|ai|sh|info|link|site|online|cloud|ru|cn))\b|\b(\d{1,3}(?:\.\d{1,3}){3})\b/gi;
const addresses = (text) => [...text.matchAll(ADDRESS)].map((m) => (m[1] ?? m[2] ?? m[3]).toLowerCase());
/** Addresses in the lines they added that our own code doesn't have yet. */
function newAddresses(base, theirs, ours) {
  const skip = [':!*.md', ':!package-lock.json', ':!*.svg'];
  const known = new Set(addresses(find('grep', '-h', '-I', '-E', '://|\\.[a-z]{2,}|[0-9]+\\.[0-9]+', ours, '--', '.', ...skip)));
  const found = new Map();
  let file = '';
  for (const line of git('diff', '-U0', '--no-color', '--no-ext-diff', base, theirs, '--', '.', ...skip).split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('+')) for (const host of addresses(line)) if (!known.has(host)) found.set(host, new Set([...(found.get(host) ?? []), file]));
  }
  return [...found].map(([host, where]) => `${code(host)} in ${[...where].map(code).join(', ')}`);
}

// ---------------------------------------------------------------- run

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const ours = git('rev-parse', '--verify', `${arg('ours', 'HEAD')}^{commit}`);
const theirs = git('rev-parse', '--verify', `${arg('theirs', 'refs/friend/main')}^{commit}`);
const out = path.resolve(arg('out', '.tmp/friend'));
const short = theirs.slice(0, 7);
const result = { status: 'none', theirs, branch: `friend/${short}`, title: '', commit: '', clashes: [] };

function finish() {
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, ['status', 'branch', 'title', 'commit'].map((k) => `${k}=${result[k]}\n`).join(''));
  console.log(`${result.status}: ${result.title || `nothing new, ${short} is already in our code`}`);
  for (const f of result.clashes) console.log(`  clash: ${f}`);
}

if (spawnSync('git', ['merge-base', '--is-ancestor', theirs, ours]).status === 0) {
  finish();
  process.exit(0);
}

const base = git('merge-base', ours, theirs);
const ourFiles = files(ours);
const [cleanBase, cleanTheirs] = [asOurs(base, ourFiles), asOurs(theirs, ourFiles)];
const merged = merge(cleanBase, ours, cleanTheirs);
const tree = writeTree(keepOurs(files(merged.tree), ourFiles));
if (git('diff', '--name-only', ours, tree, '--', '.github')) throw new Error('The merge changes .github');

const theirFiles = files(theirs);
const theirVersion = /^\d+\.\d+\.\d+$/.exec(json(theirFiles, 'package.json')?.version ?? '')?.[0] ?? '';
const ourVersion = json(ourFiles, 'package.json').version;
const label = `RL Journal NewPath${theirVersion ? ` ${theirVersion}` : ''}`;
result.status = merged.clean ? 'clean' : 'conflict';
result.title = merged.clean ? `Merge ${label} (${short})` : `${label} (${short}) clashes with our code`;
result.clashes = merged.clashes;
if (merged.clean) {
  result.commit = commitTree(tree, `${result.title}\n\nBrings in the changes of ${THEIR_REPO} up to ${short}. Keeps our name, version, icon, update address,\nworkflow files and release notes.`, ours, theirs);
}

// The description
const range = [cleanBase, cleanTheirs];
const rangeFiles = range.map(files);
const [pkgBefore, pkgAfter] = rangeFiles.map((f) => json(f, 'package.json'));
const [lockBefore, lockAfter] = rangeFiles.map((f) => json(f, 'package-lock.json'));
const changed = lines(git('diff', '--name-only', '--no-renames', ...range));
const dependencies = [...dependencyChanges(pkgBefore, pkgAfter), ...lockWarnings(lockBefore, lockAfter)];
const workflowFiles = lines(git('diff', '--name-only', '--no-renames', base, theirs, '--', '.github'));
const network = newAddresses(...range, ours);
const packageKeys = packageChanges(pkgBefore, pkgAfter);
const buildFiles = changed.filter((f) => /^(scripts|build)\/|(^|\/)\.|(^|\/)[^/]*config[^/]*\.(json|[mc]?[jt]s)$/.test(f));
const binaries = lines(git('diff', '--numstat', '--no-renames', ...range)).filter((l) => l.startsWith('-\t-\t')).map((l) => l.slice(4));
const theirName = (tree) => find('grep', '-I', '-i', '-E', 'new ?path|ascneded', tree, '--', 'src', 'scripts', 'package.json')
  .split('\n').filter(Boolean).map((l) => l.slice(tree.length + 1));
const ourMentions = new Set(theirName(ours));
const named = theirName(tree).filter((l) => !ourMentions.has(l));
const commits = git('log', '--no-merges', '--format=%h %cs %s', `${ours}..${theirs}`);
const baseFiles = files(base);
const newNotes = [...theirFiles].filter(([f, v]) => /^release-notes\/v[\d.]+\.md$/.test(f) && baseFiles.get(f)?.id !== v.id)
  .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).map(([f, v]) => `${path.basename(f, '.md')}\n${read(v.id).toString('utf8').trim()}`);
const none = (items, text) => (items.length ? list(items) : text);

const body = [
  `New commits on [${THEIR_REPO}](https://github.com/${THEIR_REPO}/commits/${theirs}) up to \`${short}\`${theirVersion ? ` (their version ${theirVersion}, ours is ${ourVersion})` : ''}.`,
  merged.clean
    ? [
        `They merge cleanly. Our name, version, icon, update address, workflow files and release notes are kept. [See what they changed](https://github.com/${THEIR_REPO}/compare/${base}...${theirs}).`,
        `**Before merging:** look through the changes, and wait for the [Build run of this branch](https://github.com/GAGBI123/rl-journal/actions/workflows/build.yml?query=branch%3A${encodeURIComponent(result.branch)}) (tests, Windows, Linux and CachyOS checks).\n**Merge with "Create a merge commit"**, not squash or rebase, or the next update clashes with this one.\nThis doesn't release anything.${theirVersion ? ` Our next version should be above ${ourVersion} and ${theirVersion}.` : ''}`,
      ].join('\n\n')
    : [
        `### Clashing files\n\n${list(merged.clashes.map(code))}`,
        details('What git says', block(cut(merged.messages.join('\n'), 5000))),
        `### Solving it\n\nIn a clean copy of our \`main\`:\n\n${block(`git fetch --no-tags https://github.com/${THEIR_REPO}.git +refs/heads/main:refs/friend/main\nnode .github/scripts/friend-merge.mjs --theirs ${short} --checkout`)}\n\nThat starts the merge on the branch \`${result.branch}\` with everything else already merged. Solve the files above, commit, and open a pull request. Merge it with "Create a merge commit", not squash or rebase.`,
      ].join('\n\n'),
  `### Their commits\n\n${block(cut(commits, 12000))}`,
  newNotes.length ? details('Their release notes', block(cut(newNotes.join('\n\n'), 8000))) : '',
  `### Look at these first\n\n**Dependencies**\n\n${none(dependencies, 'No changes.')}`,
  `**Workflow files**\n\n${workflowFiles.length ? `Left out, because workflows can get write access to this repo. Copy over by hand what we want:\n\n${list(workflowFiles.map(code))}\n\n${details('Their change', block(cut(git('diff', '--no-color', '--no-ext-diff', base, theirs, '--', '.github'), 8000), 'diff'))}` : 'No changes.'}`,
  `**New network addresses**\n\n${none(network, 'None found (addresses put together from pieces are not seen).')}`,
  packageKeys.length ? `**Other package.json changes**\n\n${list(packageKeys)}` : '',
  buildFiles.length ? `**Files that run while building or testing**\n\n${list(buildFiles.map(code))}` : '',
  binaries.length ? `**Files that aren't text**\n\n${list(binaries.map(code))}` : '',
  named.length ? `**Their name is still in**\n\n${list(named.map((l) => code(cut(l, 200))))}` : '',
].filter(Boolean).join('\n\n');
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'body.md'), `${cut(body, BODY_LIMIT)}\n`);
finish();

if (process.argv.includes('--checkout')) {
  if (git('status', '--porcelain')) throw new Error('Commit or set aside your changes first.');
  git('switch', '-c', result.branch, ours);
  git('merge', '--no-ff', '--no-commit', '-s', 'ours', '-m', `Merge ${label} (${short})`, theirs);
  git('read-tree', '-u', '--reset', tree);
  // Mark the clashes, so git asks for them before it commits.
  const gone = merged.clashes.map((f) => `0 ${'0'.repeat(ours.length)}\t${f}\0`);
  raw(['update-index', '-z', '--index-info'], [...gone, ...merged.stages.map((s) => `${s}\0`)].join(''));
  console.log(`\nThe merge is started on ${result.branch}. ${merged.clean ? 'Commit it with git commit.' : 'Solve the clashes, git add them, then git commit.'}`);
}
