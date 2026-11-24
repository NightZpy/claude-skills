#!/usr/bin/env node
// review-gate: the commit gate of review-policy v2.1 (§3c). A git commit-msg hook that wants each commit to say how it
// was verified — a `Verified:` trailer, or `Verified: none — <why>` — in one of three modes read from the BASE branch's
// .claude/review.json ("gate": "off" | "observe" | "enforce"; no file or no key → observe), never from the working tree,
// so a change cannot loosen the rule that judges it.
//   observe  log what would have been blocked (.git/review-gate.log) and let the commit through
//   enforce  block it; after 2 blocks in the same session the next commit passes (logged) so an agent never gets stuck
//
//   node review-gate.mjs install [repo]     put the hook in place (.git/hooks/commit-msg; keeps an existing one as .bak)
//   node review-gate.mjs check <msgfile>    what the hook runs
//   node review-gate.mjs range <base>..<head> [repo]  before integrating a branch: every commit in the range must carry a
//                                          valid trailer, else exit 1 with the list (the hook can be skipped; this cannot)
//   node review-gate.mjs report [repo] [N]  what the gate logged, and the last N commits of the base branch with no valid
//                                          trailer (a hook can be skipped: --no-verify, core.hooksPath; this catches it after)
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';

const git = (repo, ...a) => { const r = spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); return r.status === 0 ? r.stdout.trim() : null; };
export const TRAILER = /^Verified:[ \t]*(.+)$/gim;   // one line; any valid one counts

// The verdict for one commit message, pure: { ok, reason }.
export function judge(message, mode, blocksThisSession = 0, { merging = false, inHook = false } = {}) {
  const body = String(message || '').split('\n').filter(l => !l.startsWith('#')).join('\n');
  // A real merge (MERGE_HEAD present) is not asked; a fixup!/squash! is let through at commit time (it gets folded) but
  // not when it reaches the base unsquashed (range/report judge without inHook).
  if (merging || (inHook && /^(fixup|squash|amend)! /.test(body))) return { ok: true, reason: merging ? 'merge commit' : 'fixup commit' };
  const all = [...body.matchAll(TRAILER)].map(x => x[1].trim()), m = all.length ? [null, all[0]] : null;
  const verified = all.some(v => /^none\b/i.test(v) ? /^none[ \t]*[—–-]+[ \t]*\S{3,}/i.test(v) : /tier=T[0-4]\b/i.test(v));
  if (mode === 'off' || verified) return { ok: true, reason: verified ? 'verified' : 'gate off' };
  const why = m ? 'Verified: needs tier=T0..T4 (or "none — <why>")' : 'no Verified: trailer';
  if (mode !== 'enforce') return { ok: true, reason: `observe: would block (${why})`, would: true };
  if (blocksThisSession >= 2) return { ok: true, reason: `enforce: passed after 2 blocks this session (${why})`, would: true };
  return { ok: false, reason: why };
}

// The mode, from the base branch only (origin/main, else main, else master).
// The base: local main when the remote copy is missing or behind it (repos that never push), else origin/main; then master.
export function baseRef(repo) {
  for (const [remote, local] of [['refs/remotes/origin/main', 'refs/heads/main'], ['refs/remotes/origin/master', 'refs/heads/master']]) {
    const r = git(repo, 'rev-parse', '--verify', '-q', remote) !== null, l = git(repo, 'rev-parse', '--verify', '-q', local) !== null;
    if (r && l) return spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', remote, local]).status === 0 ? local : remote;
    if (r || l) return r ? remote : local;
  }
  return null;
}
// The mode: the strictest of what origin/main and local main say (enforce > observe > off; no file → observe), so a
// local main can make the gate stricter but never looser than the copy the team shares.
export function modeFor(repo) {
  const rank = { off: 0, observe: 1, enforce: 2 }, modes = [];
  for (const ref of ['refs/remotes/origin/main', 'refs/heads/main', 'refs/remotes/origin/master', 'refs/heads/master']) {
    if (git(repo, 'rev-parse', '--verify', '-q', ref) === null) continue;
    const txt = git(repo, 'show', `${ref}:.claude/review.json`);
    let g = 'observe'; if (txt !== null) { try { const v = JSON.parse(txt).gate; g = Object.hasOwn(rank, v) ? v : 'observe'; /* own keys only: "constructor" is not a mode */ } catch { /* unreadable: observe */ } }
    modes.push(g);
  }
  return modes.length ? modes.reduce((a, b) => rank[b] > rank[a] ? b : a) : 'observe';
}

const logFile = repo => path.join(path.resolve(repo, git(repo, 'rev-parse', '--git-common-dir') || '.git'), 'review-gate.log');   // shared by all worktrees
function readLog(repo) { try { return fs.readFileSync(logFile(repo), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } }
function logLine(repo, row) { try { fs.appendFileSync(logFile(repo), JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n'); } catch { /* not fatal: the gate never blocks on its own errors */ } }
function blocksFor(repo, session) {
  if (!session) return 0;
  // Blocks since the last commit let through after 2: the pass is for the next commit only, then counting starts again.
  const rows = readLog(repo).filter(r => r.session === session); let n = 0;
  for (const r of rows) { if (r.blocked) n++; else if (/after 2 blocks/.test(r.reason || '')) n = 0; }
  return n;
}

let self = ''; try { self = pathToFileURL(fs.realpathSync(process.argv[1] || '')).href; } catch { /* not fatal: the gate never blocks on its own errors */ }
if (import.meta.url === self) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'install') {
    const repo = path.resolve(arg || '.'), dir = git(repo, 'rev-parse', '--absolute-git-dir');
    if (!dir) { console.error(`${repo} is not a git repository`); process.exit(65); }
    // --git-path hooks honours core.hooksPath and linked worktrees (their hooks live in the common dir).
    const hooks = path.resolve(repo, git(repo, 'rev-parse', '--git-path', 'hooks')), hook = path.join(hooks, 'commit-msg'); fs.mkdirSync(hooks, { recursive: true });
    const top = git(repo, 'rev-parse', '--show-toplevel'), common = fs.realpathSync(path.resolve(repo, git(repo, 'rev-parse', '--git-common-dir') || '.git')), under = (d, root) => (d + path.sep).startsWith(root + path.sep);
    const inTree = top && under(hooks, fs.realpathSync(top)) && !under(hooks, common);   // .git/hooks is fine; .husky/ is not
    if (inTree || git(repo, 'ls-files', '--error-unmatch', hook) !== null) { console.error(`${hook} is inside the repo's tree (core.hooksPath into the tree, e.g. .husky): add 'node <review-gate.mjs> check "$1"' to it by hand instead.`); process.exit(66); }
    // An existing hook keeps running: it is kept as commit-msg.pre-review-gate and called first.
    const prev = hook + '.pre-review-gate';
    if (fs.existsSync(hook) && !fs.readFileSync(hook, 'utf8').includes('review-gate')) { if (fs.existsSync(prev)) { console.error(`${prev} already exists; not overwriting it.`); process.exit(66); } fs.renameSync(hook, prev); }
    const me = fs.realpathSync(process.argv[1]).replace(/'/g, `'\\''`);
    // A moved or deleted script must not block every commit: then the hook steps aside.
    fs.writeFileSync(hook, `#!/bin/sh\n# review-gate (review-policy v2.1)\n[ -x "$0.pre-review-gate" ] && { "$0.pre-review-gate" "$@" || exit $?; }\n[ -f '${me}' ] || exit 0\ncommand -v node >/dev/null 2>&1 || exit 0\nexec node '${me}' check "$1"\n`, { mode: 0o755 });
    console.log(`installed: ${hook} (mode from the base branch's .claude/review.json: ${modeFor(repo)})`);
  } else if (cmd === 'check') {
    const repo = git(process.cwd(), 'rev-parse', '--show-toplevel') || process.cwd(), session = process.env.CLAUDE_CODE_SESSION_ID || '';
    let msg = ''; try { msg = fs.readFileSync(arg, 'utf8'); } catch { /* not fatal: the gate never blocks on its own errors */ }
    const gd = git(repo, 'rev-parse', '--absolute-git-dir'), merging = !!gd && fs.existsSync(path.join(gd, 'MERGE_HEAD'));
    const mode = modeFor(repo), v = judge(msg, mode, blocksFor(repo, session), { merging, inHook: true });
    if (!v.ok || v.would) logLine(repo, { mode, session, subject: msg.split('\n')[0].slice(0, 120), reason: v.reason, ...(v.ok ? {} : { blocked: true }) });
    if (!v.ok) { console.error(`review-gate (enforce): ${v.reason}.\nAdd a trailer, e.g.\n  Verified: tier=T2 tests=pass e2e=verify review=sonnet rounds=1\nor explain:  Verified: none — <why>`); process.exit(1); }
    if (v.would) console.error(`review-gate (${mode}): ${v.reason}`);
  } else if (cmd === 'range') {
    const repo = path.resolve(process.argv[4] || '.');
    if (!/^[\w./@{}^~-]+\.\.[\w./@{}^~-]+$/.test(String(arg || ''))) { console.error('range needs <base>..<head>, e.g. main..my-branch'); process.exit(64); }
    const out = git(repo, 'log', arg, '--no-merges', '--format=%h%x1f%s%x1f%B%x1e');
    if (out === null) { console.error(`cannot read ${arg} in ${repo}`); process.exit(65); }
    const all = out.split('\x1e').map(x => x.trim()).filter(Boolean).map(x => x.split('\x1f')), bad = all.filter(([, , body]) => !judge(body, 'enforce', 0).ok);
    console.log(`${arg}: ${all.length} commits, ${bad.length} without a valid Verified: trailer`);
    for (const [h, subj] of bad) console.log(`  ${h} ${subj.slice(0, 100)}`);
    if (bad.length) process.exit(1);
  } else if (cmd === 'report') {
    const repo = path.resolve(arg || '.'), dir = git(repo, 'rev-parse', '--absolute-git-dir');
    if (!dir) { console.error(`${repo} is not a git repository`); process.exit(65); }
    const rows = readLog(repo);
    console.log(`mode now: ${modeFor(repo)} · logged: ${rows.length} (would block or blocked: ${rows.filter(r => r.blocked || /would block/.test(r.reason)).length}, blocked: ${rows.filter(r => r.blocked).length})`);
    for (const r of rows.slice(-15)) console.log(`  ${r.at.slice(0, 16)} ${r.blocked ? 'BLOCKED' : 'would  '} ${r.subject}  — ${r.reason}`);
    const base = baseRef(repo);
    if (base) {
      const out = git(repo, 'log', base, '-n', String(Number(process.argv[4]) || 50), '--no-merges', '--format=%h%x1f%s%x1f%B%x1e') || '';
      const bad = out.split('\x1e').map(x => x.trim()).filter(Boolean).map(x => x.split('\x1f')).filter(([, , body]) => !judge(body, 'enforce', 0).ok);
      console.log(`${base}: ${bad.length} of the last ${Number(process.argv[4]) || 50} commits have no valid Verified: trailer${bad.length ? ':' : ''}`);
      for (const [h, subj] of bad.slice(0, 15)) console.log(`  ${h} ${subj.slice(0, 100)}`);
    }
  } else { console.error('usage: review-gate.mjs install [repo] | check <msgfile> | report [repo]'); process.exit(64); }
}
