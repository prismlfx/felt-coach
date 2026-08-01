# ♠ Felt Coach — Project Index

Start here. Everything about the app and the code lives in these three docs.

| Doc | What's in it |
|---|---|
| **INDEX.md** (this file) | Map of the project, how to run it, file-by-file guide, where to change what |
| [README.md](README.md) | What the app does, feature list, honesty box |
| [SPEC.md](SPEC.md) | Design decisions, theory foundations, grading rubric |

---

## Run it

```bash
python3 serve.py
```

Then open **http://localhost:8788**. Tests: `node tests/run.mjs` (169 assertions).
No build step, no dependencies, no network calls. Progress lives in
localStorage (export/import from the Stats page).

---

## The app at a glance

Seven views, all in the left nav:

| View | Purpose |
|---|---|
| **Home** | Today's focus, top leak from real play, jump-off points |
| **Drills** | 6 drills — Preflop Opens · Facing a Raise · Pot Odds & Outs · Postflop Gym · Board Scan · Push/Fold |
| **Cash Game** | 6/9-max vs bot archetypes. Stakes incl. MXN 25/25 equal blinds; capped or uncapped (deep) tables; 100–300bb buy-ins |
| **Tournament** | 9-man SNG: levels, antes, push/fold, live ICM at the bubble |
| **Review** | Import real GGPoker histories (.zip/.txt/paste) → replayed and graded, with the math shown |
| **Theory** | 10 lessons + chart browser (RFI · facing raises · BB play · multi-raise/all-ins · push/fold), 9-max/6-max toggle |
| **Stats** | Accuracy per drill, leak counter, Coach's Report, sessions, backup |

Settings: coach verbosity (always/mistakes/silent), bot style labels, 4-color
deck, live sizing, auto-deal, speed, table sounds, **Spanish table talk**,
**table voices (TTS)**.

---

## Code map

```
index.html          shell + nav
serve.py            static server with no-cache headers
css/style.css       all styling (dark felt theme)
js/main.js          app shell: routing, settings, stats persistence
```

**`js/engine/` — rules and math (no strategy opinions)**

| File | Responsibility |
|---|---|
| `cards.js` | Card ints, deck, shuffle, hand-class labels (`AKs`), combo expansion |
| `evaluator.js` | 7-card hand evaluator + English/Spanish hand names |
| `equity.js` | Monte Carlo equity vs weighted ranges |
| `analysis.js` | Made-hand class, draws/outs, board texture, `boardDraws()` (villain-side scan) |
| `game.js` | NLHE state machine: blinds/antes, min-raise rules, side pots, showdown |

**`js/strategy/` — the poker brain**

| File | Responsibility |
|---|---|
| `ranges.js` | Range-notation parser + RFI / vs-open / vs-3bet / BB charts |
| `ranking.js` | 169 hands ranked by equity (generated — regenerate, don't hand-edit) |
| `pushfold.js` | Nash-approximate jam charts by stack/position |
| `icm.js` | Malmuth–Harville ICM + call thresholds |
| `context.js` | Reads hand state: what am I facing, position, effective stack |
| `rangemodel.js` | Per-opponent range models from observed actions + session stats |
| `coach.js` | **The coach**: advice + grading (grades, tags, EV loss) for every spot |
| `bots.js` | Opponent archetypes (station/rock/TAG/LAG/maniac) and lineups |
| `review.js` | Play-log analysis: situation categories, leak patterns, findings |

**`js/ui/` — presentation**

| File | Responsibility |
|---|---|
| `components.js` | DOM helper, cards, modals, meters |
| `table.js` | Poker table renderer, action bar, hand log (EN/ES) |
| `runner.js` | Hand loop: bot pacing, coach feedback, live nudges |
| `rangegrid.js` | 13×13 hand matrix |
| `posmap.js` | Mini position diagram + position glossary |
| `oddscalc.js` | Pot-odds calculator + Quick Odds cheat card |
| `sfx.js` | Synthesized table sounds (WebAudio, no files) |
| `voice.js` | TTS table voices + dealer (system voices, EN/ES) |

**`js/modes/` — the views** (`drills.js`, `cash.js`, `tourney.js`, `theory.js`,
`stats.js`, `review.js`)

**`js/import/` — hand histories** (`gghh.js` GG parser · `zip.js` zip reader ·
`replay.js` replays hands through engine + coach)

---

## Where to change what

| Want to… | Edit |
|---|---|
| Adjust a preflop range | `js/strategy/ranges.js` (parser takes `22+, A5s-A2s, AJo+`) |
| Change coach advice/grading | `js/strategy/coach.js` |
| Add a drill | `js/modes/drills.js` (use the `scaffold()` helper) + register in the hub and the `DRILL_NAMES` maps |
| Add a leak pattern | `PATTERNS` in `js/strategy/review.js` |
| Add/adjust a theory lesson or chart | `js/modes/theory.js` |
| Tune bot behavior | `js/strategy/bots.js` |
| Add stakes or table depths | `STAKES` / `DEPTHS` in `js/modes/cash.js` |
| Support another site's histories | new parser in `js/import/`, reuse `replay.js` |

---

## Conventions

- **Money is integers** everywhere (MXN pesos in-app; the GG parser converts
  dollars to cents). No floats in pot math.
- **Cards are ints 0–51**: `rank = c >> 2`, `suit = c & 3`.
- **"Raise to"** always means the street total, never the increment.
- Engine knows rules; strategy knows opinions; UI knows neither. Keep it that way.
- Everything offline and dependency-free — no CDN, no build, no network.

## Testing

`node tests/run.mjs` covers the evaluator, range parser, equity sanity, betting
engine (side pots, min-raise reopen, HU blinds, equal blinds), ICM, hand
ranking, play-review analysis, board scanning, and the GG import round-trip.
Add a case there for any strategy or engine change.
