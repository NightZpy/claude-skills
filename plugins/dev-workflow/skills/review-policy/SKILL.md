---
name: review-policy
description: Use whenever code needs an independent review — reviewing the working diff before a commit, reviewing a branch or PR before merge, the `requesting-code-review` step of any workflow, "revisa esto", "haz code review", "¿está bien este cambio?", or a security/correctness pass over work that was just written. Use it BEFORE claiming a change is ready to merge. Applies to work the assistant wrote itself, which is exactly when an independent reviewer matters most.
---

# Review policy — tiers, finite quota, I triage

The goal: agents build a product on their own, and the owner can trust that what they call "verified" is right, while
being asked (in the inbox) only what they truly need to look at. Two things make that work: **self-verification**
(run it, show the output) and an **independent review sized to the risk**. Quota is finite (several accounts and
harnesses, all paid for): the expensive passes are for special cases, never the default.

The reviewer produces findings; **I triage them** — a passing review is not an approval, a failing one not a mandate.
An agent reviewing its own diff in the same context rubber-stamps it: the reviewer is always a fresh agent.

## 1. Verify yourself first (every tier)

Run the tests / build / lint that cover the change and **show the output**, not "it works". UI: look at it (a screenshot
or a headless check). Then decide the tier.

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
