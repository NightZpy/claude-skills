// review-gate.mjs in a throwaway repo: the verdicts, the mode read from main (not the working tree), observe vs enforce,
// passing after 2 blocks in a session, and report catching unverified commits on main. Usage: node test-review-gate.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const G = path.join(path.dirname(new URL(import.meta.url).pathname), 'review-gate.mjs'); const M = await import(G);
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : '  -> ' + JSON.stringify(x))); if (!c) fails++; };
ok(M.judge('x\n\nVerified: tier=T2 tests=pass review=sonnet rounds=1', 'enforce').ok && M.judge('x\n\nVerified: none — docs typo', 'enforce').ok, 'a tier trailer or "none — why" passes');
ok(!M.judge('x', 'enforce').ok && !M.judge('x\n\nVerified: none', 'enforce').ok && !M.judge('x\n\nVerified: yes', 'enforce').ok, 'no trailer, a bare none or no tier is blocked in enforce');
ok(M.judge('x', 'observe').ok && M.judge('x', 'observe').would && M.judge('x', 'off').ok && !M.judge('x', 'off').would, 'observe lets it through but notes it; off ignores');
ok(M.judge('x', 'enforce', 2).ok && /after 2 blocks/.test(M.judge('x', 'enforce', 2).reason), 'after 2 blocks in a session the next passes');
ok(!M.judge('x\n# Verified: tier=T2', 'enforce').ok, 'a commented-out trailer does not count');
const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rg-'))), env = { ...process.env, CLAUDE_CODE_SESSION_ID: 'S1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (...a) => spawnSync('git', ['-C', repo, ...a], { env, encoding: 'utf8' });
git('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(repo, 'a'), '1'); git('add', '.'); git('commit', '-q', '--no-verify', '-m', 'base');
ok(M.modeFor(repo) === 'observe', 'no review.json on main → observe');
ok(spawnSync(process.execPath, [G, 'install', repo], { encoding: 'utf8' }).status === 0 && fs.existsSync(path.join(repo, '.git/hooks/commit-msg')), 'install puts the hook in place');
const commit = msg => { fs.appendFileSync(path.join(repo, 'a'), 'x'); git('add', '.'); return git('commit', '-q', '-m', msg); };
ok(commit('observed').status === 0 && /would block/.test(fs.readFileSync(path.join(repo, '.git/review-gate.log'), 'utf8')), 'observe: the commit goes in and is logged');
fs.mkdirSync(path.join(repo, '.claude')); fs.writeFileSync(path.join(repo, '.claude/review.json'), '{"gate":"enforce"}'); git('add', '.'); git('commit', '-q', '--no-verify', '-m', 'enforce on main');
git('checkout', '-q', '-b', 'work'); fs.writeFileSync(path.join(repo, '.claude/review.json'), '{"gate":"off"}');
ok(M.modeFor(repo) === 'enforce', 'the mode comes from main, not from the working tree (off there is ignored)');
const b1 = commit('no trailer 1'), b2 = commit('no trailer 2'), b3 = commit('no trailer 3');
ok(b1.status !== 0 && b2.status !== 0 && b3.status === 0, 'enforce blocks twice, then lets the third through', [b1.status, b2.status, b3.status, b1.stderr]);
ok(commit('good\n\nVerified: tier=T1 tests=pass review=sonnet rounds=1').status === 0, 'a verified commit goes in under enforce');
git('checkout', '-q', 'main'); fs.appendFileSync(path.join(repo, 'a'), 'y'); git('add', 'a'); git('commit', '-q', '--no-verify', '-m', 'skipped the hook');
const rep = spawnSync(process.execPath, [G, 'report', repo], { encoding: 'utf8' }).stdout;
ok(/mode now: enforce/.test(rep) && /BLOCKED/.test(rep) && /no valid Verified: trailer:/.test(rep) && /skipped the hook/.test(rep), 'report shows blocks and the commits on main with no trailer (the hook can be skipped)', rep);
const rg = spawnSync(process.execPath, [G, 'range', 'main..work', repo], { encoding: 'utf8' });
ok(rg.status === 1 && /2 commits, 1 without/.test(rg.stdout) && /no trailer 3/.test(rg.stdout), 'range lists the branch commits with no trailer and fails (merge-time check)', rg.stdout + rg.stderr);
ok(spawnSync(process.execPath, [G, 'range', 'main;rm', repo], { encoding: 'utf8' }).status === 64, 'range refuses anything but <base>..<head>');
ok(M.judge('fixup! x', 'enforce', 0, { inHook: true }).ok && M.judge('Merge branch y', 'enforce', 0, { merging: true }).ok && !M.judge('Merge my feature', 'enforce').ok && !M.judge('fixup! x', 'enforce').ok, 'a real merge and a fixup at commit time pass; a "Merge" title or an unsquashed fixup on the base do not');
ok(!M.judge('x\n\nVerified:\ntier=T2', 'enforce').ok && M.judge('x\n\nVerified: tier=T9\nVerified: tier=T1 ok', 'enforce').ok, 'the trailer is one line; any valid one counts');
// pass-after-2 is for the next commit only
git('checkout', '-q', 'work'); const c4 = commit('no trailer 4'), c5 = commit('no trailer 5'), c6 = commit('no trailer 6');
ok(c4.status !== 0 && c5.status !== 0 && c6.status === 0, 'after letting one through, counting starts again', [c4.status, c5.status, c6.status]);
// a linked worktree uses the same hook and log
const wt = repo + '-wt'; git('worktree', 'add', '-q', '-b', 'wtb', wt, 'main');
const wgit = (...a) => spawnSync('git', ['-C', wt, ...a], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'S2' }, encoding: 'utf8' });
fs.appendFileSync(path.join(wt, 'a'), 'w'); wgit('add', '.'); ok(wgit('commit', '-q', '-m', 'from a worktree').status !== 0, 'a commit in a linked worktree is gated too');
// an orphan hook (script moved) steps aside instead of blocking everything
const hook = path.join(repo, '.git/hooks/commit-msg'); fs.writeFileSync(hook, fs.readFileSync(hook, 'utf8').replace(/'[^']*review-gate\.mjs'/g, "'/nope/review-gate.mjs'"));
ok(commit('script gone').status === 0, 'a hook whose script is gone lets the commit through');
git('worktree', 'remove', '--force', wt);
// an existing hook is kept and still runs first
const r2 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rg2-'))), g2 = (...a) => spawnSync('git', ['-C', r2, ...a], { env, encoding: 'utf8' });
g2('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(r2, '.git/hooks/commit-msg'), '#!/bin/sh\ngrep -q ok "$1" || { echo "prev hook says no"; exit 1; }\n', { mode: 0o755 });
spawnSync(process.execPath, [G, 'install', r2]); fs.writeFileSync(path.join(r2, 'f'), '1'); g2('add', '.');
ok(g2('commit', '-q', '-m', 'nope').status !== 0 && g2('commit', '-q', '-m', 'ok\n\nVerified: none — first commit').status === 0, 'an existing commit-msg hook keeps running before the gate');
fs.rmSync(r2, { recursive: true, force: true });
const r3 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rg3-'))); spawnSync('git', ['-C', r3, 'init', '-q', '-b', 'main']); spawnSync('git', ['-C', r3, 'config', 'core.hooksPath', '.husky']);
ok(spawnSync(process.execPath, [G, 'install', r3]).status === 66 && !fs.existsSync(path.join(r3, '.husky/commit-msg')), 'a hooks folder inside the tree is refused (nothing written into the repo)');
fs.rmSync(r3, { recursive: true, force: true });
// a remote copy that is behind local main (a repo that never pushes) does not hide local main
git('update-ref', 'refs/remotes/origin/main', git('rev-list', '--max-parents=0', 'main').stdout.trim());
ok(M.baseRef(repo) === 'refs/heads/main' && M.modeFor(repo) === 'enforce', 'an origin/main behind local main: local main is the base', M.baseRef(repo));
// local main can raise the mode but not lower it below origin/main
{ const top = git('rev-parse', 'main').stdout.trim(); git('update-ref', 'refs/remotes/origin/main', top); git('checkout', '-q', 'main');
  fs.writeFileSync(path.join(repo, '.claude/review.json'), '{"gate":"off"}'); git('add', '.'); git('commit', '-q', '--no-verify', '-m', 'local main sets off');
  ok(M.modeFor(repo) === 'enforce', 'a local main saying off does not lower origin/main\'s enforce', M.modeFor(repo)); }
fs.writeFileSync(path.join(repo, '.claude/review.json'), '{"gate":"constructor"}'); git('add', '.'); git('commit', '-q', '--no-verify', '-m', 'odd gate');
git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'main').stdout.trim()); git('update-ref', 'refs/heads/main', git('rev-parse', 'HEAD~1').stdout.trim());
ok(M.modeFor(repo) === 'observe', 'a gate value that is an object key (constructor) counts as observe, never as a mode', M.modeFor(repo));
fs.rmSync(repo, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'ALL PASS'); process.exit(fails ? 1 : 0);
