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
fs.rmSync(repo, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'ALL PASS'); process.exit(fails ? 1 : 0);
