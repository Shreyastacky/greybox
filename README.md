# Greybox

**Experimental writer.** This branch is the evaluated design experiment. It missed the wider release gate. See the [trial results](docs/quality-pilot.md#decision-probes) and use [main](https://github.com/Shreyastacky/greybox) for the supervised pilot.

**A game-design workbench for small teams deciding what to prototype next.** Bring a pitch, the constraints you have to ship under, and the numbers behind a mechanic. Greybox can compare two balance settings, review the player decision, record what happened in a playtest, and export a brief your team can build from.

**Supervised pilot.** Try the local calculations and compare recorded answers from direct GPT and Gemini in the [pilot guide](docs/launch.md). The [structured review trials](docs/quality-pilot.md#december-12-structured-review-preview) missed the quality threshold. A designer should check the generated advice before using it.

## Run it

Use Node.js 22.13 or later. There are no packages to install.

### Take one sentence into a playtest

Run `npm run demo:guide -- "Two friends share a tablet. A teammate remembers the route while the driver turns."` Greybox suggests two tests. One measures what the waiting player remembers between turns. The other changes a private fact and checks whether the driver changes course. The printable guide works offline and shows which words triggered each suggestion.

### Can a high win rate hide a problem?

Run `npm run demo:decisions`. In [six illustrative attempts](examples/decision-replay.json), players won five times. Twice they succeeded using an unexpected move. In only one to three attempts did they plan a target move, execute a target move and recognize the win. Greybox names a trial to replay and what to check before changing the rules. [Use your own observations](docs/backend.md#replay-player-decisions)

### Could a helpful hint make a teammate unnecessary?

Run `npm run demo:cues`. In [Beacon Ferry](examples/co-op-signals.json), the helm needs both a navigator's call and a beacon color to score 120. Always turning left scores 72. An automatic arrow keeps the maximum at 120 while letting the helm earn every point alone.

Run `npm run demo:cues -- --plan` for a printable three-round experiment. Hide the call, then add the arrow while keeping the call hidden. Compare moves on the same situations. In [four illustrative turns](examples/co-op-trials.json) without the arrow, one move went unrecorded. The resulting 32–48 points still beat every fixed move on that mix of turns. Both commands work offline. [Test your own rules and record the results](docs/backend.md#test-player-information)

### Take a review into a playtest

Run `npm run demo:review -- --plan` for a mock moderator sheet. For a real review, download the [playtest plan](docs/backend.md#run-a-playtest) as text or JSON. Each risk keeps its original rule, prediction, instructions and previous observations together. Record what the player expected, what they did and what happened. Greybox carries that evidence into the next revision. Printing and recording use no model calls.

### Did the clue actually change the move?

Run `npm run demo:pairs`. Imagine a lighthouse game where you can light one of two reefs. In two otherwise similar situations, a signal changes which reef needs help. The same player tries both. Reverse the order for another player. In the [six illustrative pairs](examples/paired-choices.json), two got both decisions right. Even if every missing observation favored the player, at most three pairs could have succeeded. Greybox separates repeated moves from reversed responses so you can pick a missed decision to replay. [Record a paired test](docs/backend.md#paired-decisions)

### Could a queue change leave someone behind?

Run `npm run demo:matchmaking` to replay [seven queue entries](examples/queue-replay.json). Sharing the two queues doubles matched attempts from two to four. The third arrival still loses a match because their original partner now pairs with someone else. The replay shows who matched, withdrew, timed out or was still waiting when recording ended.

Send the same input to `POST /v1/matchmaking` or attach it to a review under `context.matchmaking`. Ask “What if the queue timeout is 30 seconds?” to replay the original arrivals locally. [Queue assumptions and API](docs/backend.md#replay-matchmaking)

### Which route would a player take?

Run `npm run demo:strategy` for a two-turn mining session. A player maximizing average currency should take the Deep vault twice for an expected 12.6 currency. A player chasing the 10-currency unlock should open at the Crystal vein, then take the guaranteed Quarry payout after a success or gamble on the vault after a miss. That policy unlocks the reward 80.5% of the time under the supplied rules.

Edit the [route rewards, odds and illustrative playtest counts](examples/mining-routes.json) to try your own design. The solver runs locally without a model call. Each action has a fixed duration and independent outcomes, and players can choose again after seeing each result.

### Why are players missing a beat?

Run `npm run demo:timing` to replay ten illustrative taps. The original window accepts two. A proposed window accepts seven, rescuing six misses and losing one previous hit. Shifting calibration by 45 ms reaches seven hits with the original window widths. A second recording would tell the designer whether the shift generalizes. [Timing fixture](examples/rhythm-timing.json)

### Present the balance demo

Run `npm run demo:balance`. It compares a 5% relic drop with the same drop guaranteed by run 20. At three minutes per run, the median stays at 14 runs in both versions. The 90th percentile falls from 45 runs to 20. That gives a designer a specific playtest question. Does shortening the longest waits improve the experience while preserving the typical player's progression?

The demo runs locally with zero model calls. Edit [the scenario](examples/relic-drop.json) to change the rate, attempt window or guarantee. For a design review, submit the scenario under `context.balance`. The writer and auditor see the calculated figures and the accepted review retains its worksheet. The API can export the review, tradeoffs, tests, and recorded observations as a team decision brief. [Backend guide](docs/backend.md)

`npm run demo:review` rehearses a complete design meeting with a labeled mock review. To use the configured Gemini API, run `node src/cli/demo-review.mjs --provider gemini`. Both use a temporary in-memory project and print the decision brief, a change to the guarantee, and actual model-call counts.

The demonstration also follows ten illustrative players through the original drop rule. Four got the relic, three finished without it, and three left early. Greybox retains those early exits as unknown outcomes, puts the range beside the configured odds, and carries that evidence forward to the team brief. To save a live brief, add `--out decision.txt`.

The [saved live decision brief](examples/salvage-shift-decision.txt) came from the configured Gemini API. Its median wait of 42 minutes follows from the supplied rates. Its prediction of severe drop-off still needs a player test. The cohort in this demonstration is illustrative.

### Run the studio

```powershell
npm start
```

This starts the Greybox service (API, workers and web studio) on http://127.0.0.1:4174 and opens a one-time sign-in link in your browser. It uses the model in `.env`; see Setup below. To try it without a key:

```powershell
npm run studio:mock
```

In the studio:
- **Board:** your ideas as Idea Cards, plus a pitch box with the Gentle / Honest / Brutal dial.
- **Review:** a live stage tracker while Greybox works, then the verdict, Idea HP and up to three ranked risks. Each risk has its evidence, cost, fix and a weekend test.
- **Loop:** log playtests against each risk, push back or ask questions, mark what you did with the review, then revise. Playtests and feedback carry into the next review.

The same service is an authenticated multi-tenant API for integrations: studio keys, idempotent jobs, quotas and live progress streams. See the [backend guide](docs/backend.md) for the API and operations, and [architecture](docs/architecture.md) for how it fits together.

Run `npm run demo:choices` to interpret a playtest where players could follow the intended rule or take a shortcut. It counts missed observations explicitly and calculates exactly what the sample can establish. The standalone API works without model calls. [Playtest API](docs/backend.md#record-playtest-outcomes)

The public player-choice preview connects review hypotheses to recorded behavior across revisions. Its latest six-brief evaluation delivered three reviews and averaged 49/100 on those deliveries. The default branch retains the earlier review engine. [Preview findings](https://github.com/Shreyastacky/greybox/blob/db813dc/docs/quality-pilot.md#december-11-player-choice-preview)

## How it removes slop

```
pitch → extract → draft → check quotes, sources, constraints and lint → audit a clean draft or edit → deliver or revise
```

- **[Slop Taxonomy](docs/slop-taxonomy.md):** 12 kinds of slop plus the one rule behind them all, the **Swap Test**: *if a point would still make sense in a critique of a different game, cut it.* The rules live in [src/taxonomy.mjs](src/taxonomy.mjs).
- **Output contract:** each point has a pitch anchor, a sourced mechanic or falsifiable hypothesis, a tradeoff, a concrete fix and a weekend test. The full pipeline withholds reviews that still fail after two repairs.
- **Linter** ([src/lint.mjs](src/lint.mjs)): free, deterministic phrase and structure checks.
- **Critic pass** ([prompts/critic.md](prompts/critic.md)): runs the Swap Test on every point and keeps, rewrites or cuts it.
- **Golden set** ([golden/pitches.json](golden/pitches.json)): 30 pitches, each listing what a great critique *must notice* and which generic advice would be a trap.

## Setup (free)

1. Get a free API key from **Google AI Studio** (https://aistudio.google.com/apikey). Groq and OpenRouter also work.
2. Copy `.env.example` to `.env` and paste the key into `LLM_API_KEY`. Check AI Studio for the current Flash model name and set `LLM_MODEL`.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

With no `.env`, everything runs on a **mock model** that returns fake outputs, so you can try the commands without a key.

### Optional: a stronger judge through your ChatGPT plan (Codex)

If you have the Codex CLI signed in with ChatGPT, set `LLM_JUDGE_PROVIDER=codex` in `.env`. The eval judge then runs on GPT-5.6 (`LLM_CODEX_MODEL`) while Greybox itself still runs on Gemini. That gives you an independent, stronger grader instead of Flash-Lite grading its own work.

- Each call runs `codex exec` read-only, in an empty temp folder, ignoring your `~/.codex/config.toml` and saving no session files.
- It uses your plan's usage limits. A 10-pitch `--compare` eval is about 40 judge calls.
- **Development only.** A personal ChatGPT plan is not an API, so never use it to answer other people's requests in the app.
- You can also run the whole pipeline on Codex as a quality ceiling: `--provider codex`.

## Commands

Run the CLIs with `node` directly. PowerShell eats the `--` that `npm run x -- --flags` needs.

Roast one pitch:

```powershell
node src/cli/roast.mjs "A roguelike where you're a lighthouse keeper repairing storm damage at night" --team solo --timeline "6 months" --intensity brutal
```

Options: `--platform`, `--team`, `--timeline`, `--references "Hades,FTL"`, `--intensity gentle|honest|brutal`, `--mode baseline|draft|full`, `--json`.

Compare plain chatbot vs Greybox draft vs full pipeline on 5 pitches:

```powershell
node src/cli/eval.mjs --compare --limit 5
```

For a same-model head-to-head comparison, run `node src/cli/eval.mjs --head-to-head --suite pilot`. Each system gets the same brief and a request for practical design advice. The report gives paired wins, ties, losses, unscored cases, generation time and token usage. Configure a separate judge for a live comparison. Mock scores only exercise the harness.

Other eval options: `--ids g01,g07`, `--modes full`, `--intensity brutal`, `--judge-provider codex`, `--judge-model <model>`, `--codex-model <model>`, `--delay 6000`.

Lint any text, such as feedback you got from another chatbot:

```powershell
Get-Content feedback.txt | node src/cli/lint-text.mjs
```

Run the tests:

```powershell
npm test
```

## Reading the eval report

Each run writes `reports/eval-<time>.md` (plus raw `.json`).

- **Score (0-100)** = 50 × judge quality + 35 × must-notice coverage + 15 × slop-free bonus.
- **Must-notice coverage:** did it catch the problems that actually decide whether the game works? This number matters most.
- **Weakest outputs:** the five worst critiques, with what they missed. Fix those first.
- **Traps hit** is a loose check (it also fires on "don't add a story"), so read those cases rather than trusting the count.

## The improvement loop

1. `node src/cli/eval.mjs --compare --limit 5` to get a baseline.
2. Read the weakest outputs in the report.
3. Change one thing: a prompt in `prompts/`, a rule in `src/taxonomy.mjs`, or a new golden pitch.
4. Re-run and compare. Keep the change only if the score goes up without coverage dropping.

## Free-tier notes

- An accepted full review normally needs at least four model calls. A full-mode evaluation also grades its draft and final answer. Repairs and retries increase usage. Start live evaluations with `--limit 5`.
- By default the judge is the same model as the generator, so it may favour its own style. Point `LLM_JUDGE_MODEL` at a different, stronger model when you can.
- Free tiers may use your prompts for training. Don't send private game ideas you care about through them.

## Layout

```
docs/slop-taxonomy.md   the thinking behind the rules
prompts/                extract, roast (Greybox voice), critic, judge, baseline
golden/pitches.json     30 test pitches with must-notice issues and traps
src/taxonomy.mjs        slop categories and phrase rules (single source of truth)
src/lint.mjs            deterministic slop linter
src/pipeline.mjs        extract -> draft -> lint -> critic -> lint
src/eval.mjs            judging and scoring
src/llm.mjs             OpenAI-compatible client (Gemini, Groq, OpenRouter) + mock
src/cli/backend.mjs     the service: studio, serve, api, worker, key, login, stats
src/cli/                roast, eval and lint-text commands
src/service/            HTTP API, router, auth, SSE, static assets, SQLite store, worker
src/contracts.mjs       runtime checks for structured critique stages
web/                    the Greybox studio (dependency-free ES modules)
```
