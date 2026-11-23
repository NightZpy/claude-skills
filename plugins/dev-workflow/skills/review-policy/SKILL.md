---
name: review-policy
description: Use whenever code needs an independent review — reviewing the working diff before a commit, reviewing a branch or PR before merge, the `requesting-code-review` step of any workflow, "revisa esto", "haz code review", "¿está bien este cambio?", or a security/correctness pass over work that was just written. Use it BEFORE claiming a change is ready to merge. Applies to work the assistant wrote itself, which is exactly when an independent reviewer matters most.
---

# Review policy — Codex reviews, I triage

Code review goes to **Codex** (or the tier's reviewers below), not to an inline self-review. The reviewer must be
independent: an agent reviewing its own diff in the same context reliably
rubber-stamps it.

The reviewer produces findings. **I triage them and decide what to apply** — a
passing review is not an approval, and neither is a failing one a mandate.

## How much review: the tier decides (quota is finite)

Tokens are not unlimited here, so the **tier of the change** decides how many reviews, by whom, and at what effort.
Never one fleet for everything. Classify by what the diff touches; **the highest tier that applies wins**.

| Tier | The diff touches | Review | Effort |
|---|---|---|---|
| **T0** | docs, skill text, CSS, tests only | tests (and the commit security hook if the harness has one). No reviewer. | none |
| **T1** | UI logic, additive read-only output, small internal refactors | **1** Codex review; Sonnet only if Codex is over its limit | medium |
| **T2** | server behaviour, stored state, chat or process lifecycle, parsing or printing text that other agents wrote and an agent will read, later changes to a T3 capability | **Codex** review + **1 Sonnet** on the failure and rollback paths | high |
| **T3** | who counts as the user, permission levels, sandbox, trust, secrets, removing a Mac click, a **new** capability that kills, deletes or moves user data | Fable (advisor) **once on the design, before coding**, then **1 Opus** security review + Codex adversarial | high (xhigh for Opus) |

- **Codex first** (it spends no Claude quota): `node "$CODEX" review` / `adversarial-review`, or, without the plugin,
  `peers.mjs spawn codex <name> "<read-only brief>" --model <top> --effort high` (delete the child when it reports).
- **Haiku** only for yes/no checks ("does the new test fail without the change?"), never as the only reviewer above T0.
- **Sonnet** for correctness and edge cases; **Opus** where being wrong means someone gains authority or data is lost;
  **Fable** for design questions, not for line-by-line review.
- **At most 2 rounds.** Round 2 sees only the fix diff and goes to the **same reviewer** (SendMessage), not a new agent.
- **No voting fleets, no parallel duplicates.** Aim at ≤2 reviewer runs per branch (T0: none). Brief a reviewer with
  `git show <sha>` and the question, not a tour of the repo: the fixed overhead is most of the cost.
- **T3 never downgrades for quota**: it waits, or goes to the inbox with the choice.
- **Each repo lists its T3 paths** (functions or files) in its own `CLAUDE.md`; when unsure, go one tier up.
- The report that says "verified" names **tier, reviewers, rounds**, so whoever merges can check the tier against the paths
  touched. A reviewer finding that changed code must land in a tier whose reviewers could have produced it; if not,
  the tier was too low: raise it next time.
- The tier never replaces triage, and no passing review is an approval (see the end).

## Resolve the runtime first

```bash
CODEX=$(ls -td ~/.claude/plugins/cache/openai-codex/codex/*/ | head -1)scripts/codex-companion.mjs
```

`ls -td … | head -1` matters — stale plugin versions stay in the cache.

## Preferred path: the native reviewers

Use Codex's own review harness rather than a hand-written brief. It knows how to
scope a diff and what to look for:

```bash
node "$CODEX" review [--base <ref>] [--scope auto|working-tree|branch] [--wait|--background]
node "$CODEX" adversarial-review [focus]
```

Needs a custom brief instead (a specific worry, a subsystem, a non-git artifact)?
Use the `codex:codex-rescue` subagent or the `codex:rescue` skill and pass the
diff or scope explicitly.

## Which model

Read what the account actually has — the catalogue is served per account and
changes without notice:

```bash
jq -r '.models[]?.slug' ~/.codex/models_cache.json
```

Pick by how much the review costs if it is wrong: the mid tier for a normal pass,
the light tier for a quick one, the top tier for correctness-critical, security or
subtle-logic work. Pin `--effort` explicitly — several models default to `low`,
which silently downgrades a hard review. Model missing or rejected with a 400? Drop
to the previous generation in the same cache and note it.

## When Codex cannot run

Usage limit exhausted, CLI error, not logged in, plugin absent — fall back to a
**Claude review in a fresh subagent** (fresh, so it does not inherit the reasoning
that produced the code). Size the model to the difficulty: the deep tier for
correctness-critical, security or subtle-logic passes; the workhorse tier for
lighter ones.

Re-run with Codex once it is available again if the change is still open.

Do **not** reach for an inline self-review or the native `/code-review` while Codex
is available.

## Background jobs — never stay stranded

A background review that goes quiet is not a finished review. Query the runtime
directly instead of waiting on a forwarder:

```bash
node "$CODEX" status --all          # job state + job-id
node "$CODEX" result <job-id>       # findings, once completed
```

| Status | What it means | Do |
|---|---|---|
| `running` | genuinely working; status shows elapsed + progress | report and wait |
| `completed` | findings are ready | `result <job-id>`, triage them |
| `failed` | read the error in `status` | model unsupported → drop a tier and relaunch ONCE; quota exhausted → Codex is down for this run, fall back to Claude |

If a forwarder subagent stops reporting, resume it **once**; if it still does not
deliver, bypass it and read `status`/`result` yourself. Never launch a second
review to replace one that is still running — you pay twice and reconcile two
findings lists.

## Triage is mine

Verify each finding against the actual code before acting on it. Reviewers report
plausible-but-wrong findings, and applying one blindly is how a working change
becomes a broken one. Apply what holds, say what you dismissed and why.
