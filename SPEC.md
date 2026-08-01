# Felt Coach — Design Spec

Why the app is built this way. Project map: [INDEX.md](INDEX.md).

## Goal

Take a decent-but-tight live player to consistent winner in live casino cash
games and small live tournaments. Zero-dependency web
app, runs locally, progress in localStorage.

## The target player's leaks (drives every design choice)

1. **Too tight preflop.** Fix: learn real opening ranges by position. "Playing
   more hands" means *raising more in position*, not calling more.
2. **Fit-or-fold postflop.** Fix: c-betting with range advantage, semi-bluffing
   draws, knowing the price of a call. Unpaired hands miss ~2/3 of flops.
3. **Loses when deviating** — because deviation without a framework degrades
   into passive calling. The coach grades over-loose calls as hard as
   over-tight folds, and tags them separately so the two never blur.

## Theory foundations

- **Preflop:** GTO-baseline RFI charts by position (9-max and 6-max), facing-a-
  raise charts bucketed by opener position, vs-3bet continue charts, BB defense
  by price, iso-raise guidance vs limpers. Mixed-frequency hands are graded
  leniently ("either is fine").
- **Postflop:** real-time Monte Carlo equity vs modeled opponent ranges (built
  from each opponent's actual actions + archetype + session stats), pot odds,
  implied odds, SPR, range/nut advantage by board texture, standard sizing
  families. Heuristic policy, honestly labeled — a coach, not a solver.
- **Tournaments:** Nash-approximate push/fold charts by stack and position
  (ante-adjusted), all-in calls computed live vs jam ranges, Malmuth–Harville
  ICM with bubble risk premium.
- **Live exploit layer:** vs loose-passive pools — value bet thinner and bigger,
  bluff less, iso-raise limpers big, don't slowplay, open bigger than online.
- **Mexican structures:** equal blinds (25/25) change SB play (free flop
  unraised, near-BB defense odds, 4bb opens); uncapped tables mean deep-stack
  discipline (one pair doesn't play big pots).

## Grading rubric

✅ Best · 👍 Fine (acceptable alternative / mixed-strategy hand) · ⚠️ Inaccuracy
· ❌ Mistake · 💀 Blunder, with EV loss quantified where possible and a leak tag
(`tight-fold-pre`, `station-call`, `missed-value`, `fit-or-fold`, `size`,
`shove-error`, `icm`, …). Every grade carries a why: numbers first, then
concept. Near-boundary spots are graded leniently on purpose.

## Feedback loop (the core design idea)

Drill → play → grade → **diagnose** → back to the specific drill.

Graded decisions from real play (app or imported) become a compact play log.
`review.js` turns that log into (a) situation-category accuracy — blind
defense, c-bet spots, facing bets with draws… — and (b) repeating-pattern
findings, each linked to the drill and lesson that fix it. Surfaced live in the
coach dock, at session end, on the home banner, and in Stats → Coach's Report.

## Hand-history import

GGPoker text exports (and zips) parse to structured hands, then replay through
the *real* engine with the *real* coach: rigged deck so hero's cards and the
board are true and villains get filler cards; hero's net comes from the history
itself, never the engine's showdown. Same grading as practice, so one standard
covers online play, live practice, and drills. Local-only; nothing is uploaded
or persisted.

## Engine requirements

Correct NLHE: blinds, antes (BB-ante and all-ante), min-raise rules (short
all-in doesn't reopen action), side pots, split pots with odd-chip handling,
heads-up blind reversal, equal blinds. 7-card evaluator (EN + ES hand names),
Monte Carlo equity vs weighted ranges, range-notation parser, board/draw
analysis including villain-side enumeration (`boardDraws`).

## Teaching layer

The app explains rather than asserts: pot-odds walkthroughs that plug the
hand's own numbers into the formula, a live pot-odds calculator, a Quick Odds
cheat card pinned where decisions happen, position diagrams and a seat
glossary, notation keys under every range grid, and math lines (pot · price ·
equity) on every flagged hand in Review. Terminology is defined where it first
appears — the student is learning the vocabulary alongside the strategy.

## Immersion

Synthesized table sounds (WebAudio), optional Spanish table talk, and TTS
voices for bots + dealer (EN/ES) so practice resembles the target room. Voice
pacing is speech-driven with a hard cap so the game never stalls.

## Architecture

Vanilla ES modules, no build, no network. `python3 serve.py` (no-cache static
server). Engine knows rules; strategy knows opinions; UI knows neither.
See [INDEX.md](INDEX.md) for the file-by-file map.

## Honest limitations (shown in-app)

Charts are simplified GTO baselines; push/fold is Nash-approximate; the
postflop coach is heuristics + live equity, not a solver; bot reads are
estimates; practice tables deal rake-free.

## Later ideas

Rake-aware session P&L, hand-history support for other sites, solver-chart
import, single-file mobile bundle, real-bankroll tracker, straddle/bomb-pot toys.
