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

const git = (repo, ...a) => { const r = spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
export const TRAILER = /^Verified:\s*(.+)$/im;

// The verdict for one commit message, pure: { ok, reason }.
export function judge(message, mode, blocksThisSession = 0) {
  const body = String(message || '').split('\n').filter(l => !l.startsWith('#')).join('\n');
  const m = TRAILER.exec(body);
  const verified = m && (/^none\b/i.test(m[1].trim()) ? /^none\s*[—–-]+\s*\S{3,}/i.test(m[1].trim()) : /tier=T[0-4]\b/i.test(m[1]));
  if (mode === 'off' || verified) return { ok: true, reason: verified ? 'verified' : 'gate off' };
  const why = m ? 'Verified: needs tier=T0..T4 (or "none — <why>")' : 'no Verified: trailer';
  if (mode !== 'enforce') return { ok: true, reason: `observe: would block (${why})`, would: true };
  if (blocksThisSession >= 2) return { ok: true, reason: `enforce: passed after 2 blocks this session (${why})`, would: true };
  return { ok: false, reason: why };
}

// The mode, from the base branch only (origin/main, else main, else master).
export function modeFor(repo) {
  for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
    if (git(repo, 'rev-parse', '--verify', '-q', ref) === null) continue;
    const txt = git(repo, 'show', `${ref}:.claude/review.json`);
    if (txt === null) return 'observe';
    try { const g = JSON.parse(txt).gate; return ['off', 'observe', 'enforce'].includes(g) ? g : 'observe'; } catch { return 'observe'; }
  }
  return 'observe';
}

function logLine(repo, row) { try { fs.appendFileSync(path.join(git(repo, 'rev-parse', '--absolute-git-dir') || path.join(repo, '.git'), 'review-gate.log'), JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n'); } catch {} }
function blocksFor(repo, session) {
  if (!session) return 0;
  try { return fs.readFileSync(path.join(git(repo, 'rev-parse', '--absolute-git-dir'), 'review-gate.log'), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(r => r.session === session && r.blocked).length; } catch { return 0; }
}

let self = ''; try { self = pathToFileURL(fs.realpathSync(process.argv[1] || '')).href; } catch {}
if (import.meta.url === self) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'install') {
    const repo = path.resolve(arg || '.'), dir = git(repo, 'rev-parse', '--absolute-git-dir');
    if (!dir) { console.error(`${repo} is not a git repository`); process.exit(65); }
    const hp = git(repo, 'config', '--get', 'core.hooksPath'), hooks = hp ? path.resolve(git(repo, 'rev-parse', '--show-toplevel') || repo, hp) : path.join(dir, 'hooks'), hook = path.join(hooks, 'commit-msg'); fs.mkdirSync(hooks, { recursive: true });
    if (fs.existsSync(hook) && !fs.readFileSync(hook, 'utf8').includes('review-gate')) fs.renameSync(hook, hook + '.bak');
    fs.writeFileSync(hook, `#!/bin/sh\n# review-gate (review-policy v2.1)\nexec node ${JSON.stringify(fs.realpathSync(process.argv[1]))} check "$1"\n`, { mode: 0o755 });
    console.log(`installed: ${hook} (mode from the base branch's .claude/review.json: ${modeFor(repo)})`);
  } else if (cmd === 'check') {
    const repo = git(process.cwd(), 'rev-parse', '--show-toplevel') || process.cwd(), session = process.env.CLAUDE_CODE_SESSION_ID || '';
    let msg = ''; try { msg = fs.readFileSync(arg, 'utf8'); } catch {}
    const mode = modeFor(repo), v = judge(msg, mode, blocksFor(repo, session));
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
    let rows = []; try { rows = fs.readFileSync(path.join(dir, 'review-gate.log'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch {}
    console.log(`mode now: ${modeFor(repo)} · logged: ${rows.length} (would block or blocked: ${rows.filter(r => r.blocked || /would block/.test(r.reason)).length}, blocked: ${rows.filter(r => r.blocked).length})`);
    for (const r of rows.slice(-15)) console.log(`  ${r.at.slice(0, 16)} ${r.blocked ? 'BLOCKED' : 'would  '} ${r.subject}  — ${r.reason}`);
    const base = ['origin/main', 'main', 'origin/master', 'master'].find(ref => git(repo, 'rev-parse', '--verify', '-q', ref) !== null);
    if (base) {
      const out = git(repo, 'log', base, '-n', String(Number(process.argv[4]) || 50), '--no-merges', '--format=%h%x1f%s%x1f%B%x1e') || '';
      const bad = out.split('\x1e').map(x => x.trim()).filter(Boolean).map(x => x.split('\x1f')).filter(([, , body]) => !judge(body, 'enforce', 0).ok);
      console.log(`${base}: ${bad.length} of the last ${Number(process.argv[4]) || 50} commits have no valid Verified: trailer${bad.length ? ':' : ''}`);
      for (const [h, subj] of bad.slice(0, 15)) console.log(`  ${h} ${subj.slice(0, 100)}`);
    }
  } else { console.error('usage: review-gate.mjs install [repo] | check <msgfile> | report [repo]'); process.exit(64); }
}
