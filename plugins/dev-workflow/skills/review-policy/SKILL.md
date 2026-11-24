---
name: review-policy
description: Use whenever code needs an independent review — reviewing the working diff before a commit, reviewing a branch or PR before merge, the `requesting-code-review` step of any workflow, "revisa esto", "haz code review", "¿está bien este cambio?", or a security/correctness pass over work that was just written. Use it BEFORE claiming a change is ready to merge. Applies to work the assistant wrote itself, which is exactly when an independent reviewer matters most.
---

# Review policy — verify by running it, tiers, finite quota, I triage

The goal: agents build a product on their own, and the owner can trust that what they call "verified" is right, while
being asked (in the inbox) only what they truly need to look at. Two things make that work: **self-verification**
(run it, show the output) and an **independent review sized to the risk**. Quota is finite (several accounts and
harnesses, all paid for): the expensive passes are for special cases, never the default.

The reviewer produces findings; **I triage them** — a passing review is not an approval, a failing one not a mandate.
An agent reviewing its own diff in the same context rubber-stamps it: the reviewer is always a fresh agent.

## 1. Verify yourself first (every tier): run the change

Verification means **running the change end to end**, the way a person or QA would — not only unit tests. Cheap checks
first (tests, build, lint), then the real thing: the web app in a browser (Claude in Chrome or Playwright), mobile in a
simulator/emulator, desktop with computer use, a backend by running the service locally against real requests.
**Show the output** (command and result, a screenshot with what it shows), never "it works".

- **A `verify` skill per repo** (`.claude/skills/verify/SKILL.md`, as close to the code as possible): how to boot the app,
  drive it and check it — the repo's smoke-test harness. Use it before every commit. If the repo has none, write it the
  first time you need it, and make it fast and reliable: it is what lets many agents work at once.
- **A check still failing after 3 fix attempts → stop and bring in a person** (inbox, with what was tried). Do not loop.
- **Flaky tests are fixed, never retried**: no sleeps, no "run it again". No root cause found → delete the test and write
  down why.
- Tests worth writing: **end-to-end** first (hard to fool: the feature works or not); **property tests** for invariants,
  round-trips and idempotency (fast-check, Hypothesis, proptest); **differential tests** (old vs new on the same inputs)
  for migrations and rewrites.

Then decide the tier.

## 2. The tier decides (highest that applies wins; unsure → one up)

| Tier | The change touches | Reviewers (model · provider) | Effort |
|---|---|---|---|
| **T0** | docs, text, styles, tests only | none — tests only (Haiku for a typo pass, optional) | — |
| **T1** | local, reversible, additive or read-only behaviour | **1**: Sonnet (Claude) or Astra (OpenAI, via Codex) | medium |
| **T2** | behaviour, stored data, process/chat lifecycle, parsing input other agents or users wrote | **1** by default (the other provider if it has quota, else Sonnet); **2** (other provider + Sonnet) if stored data changes irreversibly or the repo config says so | high |
| **T3** | access, identity, secrets, trust/sandbox, removing a human confirmation, data loss | **Opus adversarial** (security) **+ 1 correctness** (Astra or Sonnet). No Fable. | high, Opus max |
| **T4** | architecture, data model, contracts between systems, the security model | **Fable on the design before coding** + Opus adversarial on the code + 1 more (Astra or Sonnet). Anything irreversible also goes to the owner. | max |

Each repo lists its own T3/T4 paths (functions, files) in its `CLAUDE.md`.

## 3. Graduate it: per-repo config, cheap defaults

Read `.claude/review.json` (or a `## Review` section in `CLAUDE.md`) if the repo has one; otherwise use the defaults.

| Setting | Values | Default |
|---|---|---|
| `voting` — several find, another confirms | `off` · `tiebreak` · `light` · `full` | **off**. `tiebreak` only when the two T3 reviewers contradict each other (a third, other provider, rules on the disputed findings). `light` (2 finders of different providers + 1 verifier, ~2× cost) or `full` (3+3, ~3–4×) only when the owner asks for that change |
| `t2Reviewers` | 1 · 2 | **1** |
| expensive models | Fable · Opus max | **T4** (Fable, design) and **T3** (Opus) only |
| accounts | profiles / harnesses with quota | the one with **most headroom**; none above 85 % weekly / 90 % in 5 h |
| `askUser` — what goes to the inbox | — | T3/T4 irreversible steps, product decisions, blockers. Nothing else |
| `preRestartCheck` — try on a throwaway instance before restarting the real service | — | T3/T4 only |

## 3b. Checks the change cannot touch

- **The rules that judge a change are read from the base branch** (`main`): the repo's review rules (`REVIEW.md` or the
  `## Review` / T3 section of `CLAUDE.md`) and `.claude/review.json`. A diff that edits them is reviewed against main's
  copy, and editing them is at least T3.
- **A review is valid for one commit.** New commits after it → the review is stale; re-review the new diff (round 2).
- **A reliability checklist with triggers** (in `REVIEW.md`): each item is "if the diff touches X, check Y", with the
  incident or PR behind it (e.g. "a stored message gets a new field → old records without it still load"). The reviewer
  checks only the items whose trigger matches the diff — nobody has to remember past outages.
- **Code owners write the checks**; when a check pulls in a person, it says why.

## 3c. Stamp and gate (for wrappers: Conclave, the bridge)

- **Every commit carries how it was verified**: a trailer such as `Verified: tier=T2 tests=pass e2e=verify-skill
  review=sonnet rounds=1` — or `Verified: none` (so unverified commits can be found).
- **A commit gate** with three modes: `off` · `observe` (logs what it would have blocked, to tune false positives) ·
  `enforce` (blocks a commit with no verification; the commit message can explain why; after 2 blocks in a session the
  next one passes so an agent never gets stuck). **New gates start in `observe`.**
- Ready-made: `node scripts/review-gate.mjs install [repo]` (a commit-msg hook; mode from the base branch's
  `.claude/review.json` `"gate"`, default observe) and `review-gate.mjs report` (what it logged, and the base branch's
  commits with no trailer — a hook can be skipped, so check after too). Copy it as is; do not edit a vendored copy.
- **Skipping hooks is not allowed** (`--no-verify`, `core.hooksPath=/dev/null`, `-c core.hooksPath=`) unless the commit
  says why in its trailer (`Verified: none — <why>`). Whoever integrates a branch runs
  `review-gate.mjs range main..<branch>` first: a commit with no valid trailer is sent back, not merged.

## 3d. Learn from misses (and prune)

- A bug found later, or the same review comment on **2+ changes** and detectable from a diff → it becomes a rule
  (`REVIEW.md` trigger, a hook, a lint, or a `CLAUDE.md` line). Fix the source, not only the line.
- Findings are tagged **Important / Nit / Pre-existing** (pre-existing: not the author's fault, does not block).
- Track reverts and changes rejected before merge; if they rise, raise the tier for that area.
- Rules, checklists and test suites only grow if left alone: **prune them on a routine** so they stay worth running.

## 3e. Show the plan and its cost first

Before launching any reviewer, show the plan: **how many agents, which models (provider), how each runs, and the estimated
tokens**, plus what a 2nd round would add. The user (or the inbox, for an autonomous run with an unusual plan) may swap a
model, drop or add an agent, change the voting — or say go.

- With the bridge: `node <bridge>/claude/review-plan.mjs plan [--tier T] [--swap opus=sonnet] [--drop astra] [--add haiku:typos] [--set voting=light]`
  (it suggests the tier from the diff and the repo's T3 list; estimates come from logged runs once a model has 3).
- Without it: the same table by hand, with these per-run estimates: Haiku ~30k, Sonnet ~65k, Opus ~85k, Fable ~120k,
  Astra (Codex quota, not Claude's) ~70k; a 2nd round ≈ half.
- After each review run, log what it spent: `review-plan.mjs log --model <m> --tokens <n> --tier <T>`; `review-plan.mjs cost`
  shows the week by tier and model.

## 4. Who runs the reviewers

Roles, not brands: **other provider** = OpenAI models through Codex (Astra today); **Claude** = Sonnet / Opus / Fable.

- **Codex, with the bridge**: a read-only Codex child — `peers.mjs spawn codex <name> "<brief>" --model <top> --effort high`;
  check `git status` is clean after it, and stop/delete the child when it reports. (The openai-codex plugin's brokers leak
  processes; do not depend on it.)
- **Codex, without the bridge**: the Codex CLI in a read-only sandbox (`codex exec --sandbox read-only "<brief>"`), then
  the same clean-tree check.
- **Codex unavailable** (quota, login, CLI error): a Claude reviewer of the same weight on the profile with most headroom.
  No quota anywhere: T0–T2 wait; T3/T4 ask the owner. **T3/T4 never downgrade for quota.**
- **Claude reviewers**: a fresh subagent (or a child session on another profile) with `git show <sha>` and the question —
  not a tour of the repo; the fixed overhead is most of the cost.
- Every brief that may run tests says: **never `pkill`/`killall`, never touch the live service's port; stop only your own
  test process by its pid.**

## 5. Rounds, reports, triage

- **At most 2 rounds.** Round 2 sees only the fix diff and goes to the **same reviewer** (resume it), not a new one.
- No parallel duplicates of the same review; never launch a second review to replace one still running.
- The "verified" report names **tier, reviewers (model · provider), rounds**, and what was dismissed and why. A finding
  that changed code must be one the tier's reviewers could produce; if a higher tier caught it later, the tier was too low.
- **Triage is mine**: check each finding against the code before acting; apply what holds, say what I dismissed and why.
