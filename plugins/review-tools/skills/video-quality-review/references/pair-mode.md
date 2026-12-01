# Pair modes

## Inputs
- Mode A: reference file + replica file + each one's own request. The two
  requests usually differ (the replica's brief may fix a palette, sources,
  no music). A difference the replica's request orders is
  `deferred_to_request`: listed, never scored.
- Mode B: n files rendered from one script and one voice track.
- Owner rules (no disclaimer labels, sources small on screen) arrive as
  `requirements` of the request; the single reviews score them.

## Steps
1. **Single reviews** (runner, describer, judge) — SKILL.md steps 0–9 per member,
   frozen. A reference is reviewed once: cache its directory by sha256 and
   reuse it for every replica. For C2, run `onscreen` on each member so
   `onscreen.json` carries the dwell numbers.
2. **Style traits, mode A only** (describer) — from the reference's contact
   sheets and two motion strips: 5–8 traits a viewer can see (ground and
   palette roles, texture, type treatment, how things enter and leave, stepped
   or continuous motion, camera, layout grammar, music bed present). Cached.
3. **Build the pair** (runner) — `vqr.py pair DIR_A DIR_B --out P [--reference a] [--swap]`
   writes `pair_input.json` in `P`, `<P>.key.json` beside it (outside the judge's directory; never shown to the judge) and strips:
   opening (0.5, 1.5, 2.5 s), ending (last 2 s), three beats, and each video's
   longest hold (8 tiles over 2 s: motion cannot be read from one still).
   Shared audio: the same timestamps. Otherwise 25 %, 50 %, 75 % of each
   duration, and `beats: structural` says the beats are not the same sentence.
4. **Judge the pair** (fresh context). Reads `pair_input.json` and the strips.
   Never the videos' paths, the single judges' prose, or `<P>.key.json`.
5. `vqr.py check P/pair.json` until PASS; freeze (sha256).
6. Mode B: repeat 3–5 for every pair in both orders, with `P = <pairs dir>/<name>` so the
   key lands at `<pairs dir>/<name>.key.json`, then `vqr.py compare <dirs> --pairs <pairs dir> --out family.json`.
   `compare` takes the family labels from the keys, and fails on a pair with one order only or an outcome that is not X|Y|tie.

## Criteria
| id | criterion | measured part (`pair_input.json`) | judged part |
|---|---|---|---|
| C1 | motion continuity | `still_fraction`, `longest_hold_s` | the hold strips: a held document or a frozen scene |
| C2 | pacing and reading time | `cuts_per_min`, `short_dwell_share` | whether each beat lasts long enough to be understood, and no longer; whether the picture develops from beat to beat |
| C3 | typography | — | hierarchy, size at delivery, consistency across beats |
| C4 | composition | `empty_band_share` | frame fill, scale of the main element, clutter |
| C5 | audio | `lufs`, `true_peak`, `continuous_bed`, `longest_speech_gap_s` | sync by the single reviews' findings |
| C6 | style fidelity (mode A) | — | each trait: `present`, `own-variant`, `absent`, `deferred-to-request` |

Each criterion gets `winner: X | Y | par` and `margin: slight | clear`.

- **Measured first.** If a measured part is outside its tolerance, it decides
  the winner. The judge may overrule it only by showing on the strips that the
  number counts an intended property (animation on twos, a document held to be
  read). Then: `par`, `metric_overruled: "<what the strip shows>"`, and the
  criterion goes in `escalate`.
- **`par` is a claim.** It needs the measured part inside tolerance and three
  beats where the strips show nothing a viewer would notice.
- **Both sides or nothing.** Evidence names a strip tile or a metric for X and
  for Y.
- **Creativity.** A different layout, shot, order or content is never a loss.
  `own-variant` counts as `present`. C6 is lost `slight` with one or two traits
  `absent`, `clear` with half or more.
- **Role.** `X`/`Y` are assigned by `pair`; the judge learns which is the
  reference only on reaching C6, after C1–C5 are written.

Tolerances (*chosen by us*, uncalibrated): `still_fraction` 10 points = par,
25 = clear (FINDINGS #13 gaps: vox 0.41, HUD 0.22); `short_dwell_share` 10 / 25
points; `cuts_per_min` is context, never a winner by itself.
`still_fraction` counts frames equal to a neighbour: an animation on twos
reads about half still, so a high value is a lead for the strip, not a verdict.

## Outcome — computed by `check`
Points per criterion: slight 1, clear 2, for its winner.
- Mode A, from the replica's side: `AHEAD` (won ≥ 1, lost none) · `AT PAR`
  (lost none) · `CLOSE` (lost ≤ 2, all slight) · `BEHIND` (anything else).
- Mode B: the winner has more points; equal points is a tie. (A member whose
  frozen verdict is DO NOT SHIP losing to one whose is not is applied by the
  controller when it reads the ranking; `check` does not.)

## Tournament (mode B)
- n ≤ 5: every pair. n > 5: order by `compare`'s ordering, then pair each
  member with the two next to it on either side.
- Every pair twice, `--swap` on the second, each in a fresh context. The two
  agree → that result. They disagree → a tie with `order_disagreement: true`.
- Ranking: wins minus losses. Ties stay ties. A cycle (A>B>C>A) is reported in
  `cycles` and not broken.
- Tiers: one tournament per tier, then one among the tier winners, all blind.
  `vqr.py unblind family.json key.json` is the controller's, not a judge's: it
  prints the ranking with the controller's own labels (profile, cost). "Worth
  it" is the controller's call: `yes` only when the dearer winner beat the
  cheaper one in both orders with a `clear` criterion.

## What the controller checks, and cost
`pair.json` → `controller_check`: at most three deciding criteria, each with
its strip path and metric. The controller opens those and everything in
`escalate` — overruled metrics, order disagreements or cycles that change
rank, every `BEHIND` — and nothing else. Runner and describer: Haiku. Pair
judge: Sonnet, ≤ 12 images per comparison.

## Not built
A dedicated `motion` metric (per-frame local change): Step 0 showed the
existing `still_fraction` already orders the reference below the control in
both cases we have. Revisit if a pair appears where it does not. Not built
either: `in_slot_share` (text-to-word sync) and a "busiest second" strip.
