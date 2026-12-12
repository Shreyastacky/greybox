# Greybox backend

Greybox reviews a game brief, identifies the next design decision, explains its cost and proposes a prototype to test it. Customers can question a review, record what they did with it and submit a revised brief. The local studio and integrations use one service and SQLite store.

## Run locally

Use Node.js 22.13 or later. The service uses built-in SQLite and HTTP, and serves the web studio itself.

```powershell
npm start
```

That runs `backend.mjs studio --open`: the API, two workers and the web studio on http://127.0.0.1:4174, signed in through a one-time link it prints and opens. `npm run studio:mock` does the same with the simulated model. For a fresh link, run `node src/cli/backend.mjs login local`.

To use the API directly, start a server and issue a key:

```powershell
node src/cli/backend.mjs serve --provider mock
```

In another terminal, issue a tenant credential and submit a job:

```powershell
$studioKey = node src/cli/backend.mjs key example-studio
$auth = @{ Authorization = "Bearer $studioKey" }
$submitHeaders = $auth.Clone()
$submitHeaders['Idempotency-Key'] = [guid]::NewGuid().ToString()
$api = 'http://127.0.0.1:4174'
$body = @{
  pitch = 'Two players share a map. One sees the route, the other steers.'
  context = @{ team = 'Two developers'; timeline = 'Six weekends'; requirements = @('Both players must participate.') }
} | ConvertTo-Json -Depth 4
$job = Invoke-RestMethod "$api/v1/reviews" -Method Post -Headers $submitHeaders -ContentType application/json -Body $body
do {
  Start-Sleep -Seconds 1
  $job = Invoke-RestMethod "$api/v1/jobs/$($job.id)" -Headers $auth
} while ($job.state -in @('queued','running'))
$job | ConvertTo-Json -Depth 10
```

Use `npm run backend` for the configured API generator. The default bind address is loopback. A deployment can terminate HTTPS at a reverse proxy on the same host. `api` and `worker` are separate CLI commands for running the admission process and one or more inference workers against the same local database. `serve` runs both. The service has no runtime package dependencies.

Each new job is pinned to the provider, generator, auditor and quality version that admitted it. During an upgrade, drain outstanding jobs with their matching worker before retiring that build. When upgrading a database that predates profiles, start the first service with the original configuration so it can adopt the unassigned backlog.

To send only the last repair attempt to another model on the same endpoint, set `LLM_REPAIR_MODEL`. Choosing a different repair model gives that worker a distinct queue profile. The usual deadline, attempt budget and final independent acceptance check still apply. Calculated tuning alternatives from the review discussion are included in that revision's exported decision brief.

`LLM_DELAY_MS` spaces provider requests across workers sharing the same SQLite database, endpoint and API key. A retry also reserves a slot. The database stores a credential fingerprint. Sustained transport or upstream service failures stop a stage after three failed attempts, subject to the existing review deadline and request budget.

`node src/cli/backend.mjs stats` includes attempts, answered calls and token usage grouped by provider and requested model. This supports pricing different generator, editor and audit models at their respective rates. Calls recorded before per-model metering appear under a null identity.

## Execution path

```mermaid
flowchart LR
    Client --> API["Authenticate and validate"]
    API --> DB[("SQLite / WAL")]
    DB --> Worker["Lease and reserve usage"]
    Worker --> Extract["Extract decision and commitments"]
    Extract -->|insufficient brief| Clarify["Return questions"]
    Extract --> Draft["Draft and critique"]
    Draft --> Gates["Check anchors, evidence, lint and commitments"]
    Gates --> Reader["Audit recommendation and experiment"]
    Reader -->|passes| Result["Persist result"]
    Reader -->|objections| Repair["Targeted revision"]
    Gates -->|defect| Repair
    Repair --> Gates
    Result --> DB
    Clarify --> DB
```

| Boundary | Owner | Contract |
| --- | --- | --- |
| Request admission | `src/service/api.mjs`, `src/input.mjs` | Authenticate bearer token, validate bounded JSON, derive tenant from token, normalize brief. |
| Job and usage storage | `src/service/database.mjs` | Works with `src/service/admission.mjs` on atomic deduplication and quota admission. Owns leases, fenced commits, persistent outbound-call reservations and feedback. |
| Execution | `src/service/worker.mjs` | One job per worker, finite deadline and provider budget, public result or clear terminal state. |
| Design reasoning | `src/pipeline.mjs`, `src/discussion.mjs` | Critique, revision and follow-up use common inference and acceptance checks. |
| Acceptance | `src/quality.mjs`, `src/commitments.mjs` | Resolve quote IDs, attach editorial source facts, identify known contradictions, audit each required constraint. |
| Benchmark | `src/eval.mjs`, `src/release.mjs` | Score golden risks, track withheld cases, check complete reports against the current engine and data. |

## API

All `/v1` routes need a bearer key or a browser session. The service stores only digests. Provision credentials with `key TENANT`. `revoke TENANT` disables that tenant's keys and ends its sessions. Use a fresh idempotency key for each distinct submission and reuse it when retrying a lost response. Replays return the same job. Reusing a key for a different endpoint, target or brief returns 409. Retrying a project operation after a rename or archive returns its original job and the current project state.

| Request | Behavior |
| --- | --- |
| `POST /v1/session` | Exchanges `{"key":"gb_…"}` for an HttpOnly session cookie (needs `X-Greybox-CSRF: 1`). `GET` returns the tenant and active model; `DELETE` signs out. |
| `GET /auth/local?code=…` | Redeems a one-time sign-in link from `studio` or `login TENANT`, then redirects to the studio. |
| `GET /v1/projects` | Project summaries for Idea Cards: latest state, verdict, impacts, design and feedback. `?archived=1` lists the archive. |
| `POST /v1/projects` | Same brief fields as `/v1/reviews`. Creates the project and its first review job in one transaction. Idempotent. |
| `GET /v1/projects/{id}` | Every revision with its brief, review, feedback, playtests and questions. |
| `POST /v1/balance` | Calculate a current and optional candidate loot or currency progression scenario synchronously. Accepts the same worksheet as `context.balance`. |
| `POST /v1/strategy` | Calculate the best opening for expected currency and for reaching an unlock. Returns each route's value, next moves after success and failure, and an optional projection from observed opening counts. |
| `POST /v1/timing` | Replay recorded input offsets against the current and optional proposed hit windows. Returns early and late misses, hits recovered and lost, and the best fixed calibration for the current window on this sample. |
| `POST /v1/matchmaking` | Replay queue entries under one or two policies and inspect each attempt, including unfinished waits. |
| `POST /v1/cues` | Find cues that change the optimal move, reveal an unintended shortcut or leave two situations indistinguishable. |
| `POST /v1/cues/playtest` | Score one condition using its recorded mix of trials, including missing moves. |
| `POST /v1/playtest/guide` | Post a pitch and optional review context. Receive a local suggested guide immediately, or add `?format=txt` for a printable sheet. |
| `POST /v1/playtest/decisions` | Compare plans, registered moves, results and perceived outcomes. Accepts explicit missing observations. |
| `GET /v1/reviews/:id/worksheets` | Retrieve the review's supplied calculations immediately, even while the writer is queued or if the provider fails. The owning tenant can also retrieve the full queue replay from the saved trace. |
| `POST /v1/strategy/question` | Submit `strategy` and `question` for a reversible change. Try “What if Deep vault succeeds 20% of the time?”, “What if the unlock costs 12?” or “What if we have 3 turns?” The same questions work in a review with a saved strategy. |
| `POST /v1/balance/playtest` | Provide `balance` and `cohort` to compare observed first drops with the configured rule. Runs locally and synchronously without a review job. |
| `POST /v1/balance/question` | Accepts a `question` and optional `balance` worksheet. Answers supported probability and tuning questions locally. A request for a relative change without a worksheet returns `needsInput`. |
| `GET /v1/reviews/{id}/brief` | Download the accepted review as a plain-text decision brief with its worksheet, observations and designer feedback. Reads have no model cost. |
| `GET /v1/reviews/{id}/playtest-plan` | Return one moderator card per accepted finding, with previous observations. Add `?format=txt` for a printable copy. |
| `PATCH /v1/projects/{id}` | `title` and/or `archived`. |
| `POST /v1/projects/{id}/revisions` | Submits the next brief. The server threads the last playtests and feedback into its context. Returns 409 while a review is running or the project is archived. |
| `POST /v1/reviews/{id}/playtests` | `{"point":0,"note":"…"}` records an observation against one reviewed risk. |
| `GET /v1/jobs/{id}/events` | Server-sent events: `progress` (state and pipeline stage), then `done` with the full job. |
| `GET /ready` | Database readiness, for load balancers. |
| `POST /v1/reviews` | Required `pitch`. Optional `title`, `intensity`, `previous_review` and `context` with `platform`, `team`, `timeline`, `references`, `requirements`. Returns a job and a polling location. For a project-linked review, `previous_review` must be the latest usable revision of an active project with no pending review. An omitted title inherits the project title. |
| `GET /v1/jobs/{id}` | Returns queued, running, succeeded, needs_input or failed. A successful review contains ranked points with cost, fix and experiment. A needs_input result contains questions. Resubmit the clarified full brief using a fresh key and the earlier ID as `previous_review`. |
| `POST /v1/reviews/{id}/questions` | Accepts `{"question":"Which behavior should our first playtest measure?"}`. Captures the review, feedback, the latest eight playtests on that review, explicit requirements and at most four completed recent exchanges at submission time. Returns a job. |
| `PUT /v1/reviews/{id}/feedback` | Accepts `decision` of `used`, `testing` or `discarded`, and an optional `note`. Replaces the current feedback for that review. A subsequent linked review receives the designer's note and the previous pitch. |
| `GET /v1/usage` | Tenant admissions and job states for the current UTC day, configured limits, and usage from finalized jobs submitted that day. Each individual job also exposes its recorded provider usage. |
| `GET /health` | Process liveness. |

Run `node src/cli/backend.mjs stats` for aggregate job outcomes, designer decisions and per-stage model usage. Its 30-day adoption section counts delivered real reviews, reviews with feedback, reviews marked used, distinct studios and studios receiving reviews on multiple UTC days. A studio is an operator-issued tenant. The command omits briefs, replies and keys.

For a rejected job, `node src/cli/backend.mjs diagnose JOB_ID` retrieves the final acceptance objections and pass history or the stage that produced malformed output. This local operator command can include project-specific feedback. The customer endpoint returns only the public terminal status and error code.

## Failure and cost controls

- The default is 30 submissions per tenant per UTC day and four queued or running submissions per tenant. Set `GREYBOX_DAILY_LIMIT` and `GREYBOX_PENDING_LIMIT` to configure them. Duplicate requests are resolved before quota checks. Overflow returns 429.
- Each running attempt has a four-minute wall-clock deadline. Each job can reserve twelve outbound provider requests total, including retries across worker recovery. Each generation request asks for up to 4,096 output tokens. The worker records completed token counts from provider responses.
- A crashed worker's 60-second lease can be reclaimed once. An expired or superseded worker cannot publish. An interruption after dispatch may leave a reserved call without a usage receipt. Provider invoices remain authoritative for charges.
- The job's final error distinguishes `quality_withheld`, `model_contract`, `model_budget`, `deadline`, `provider_failed` and `worker_interrupted`. A rejected answer is never returned as a successful review.
- `serve` and `studio` run two workers in-process. Set `GREYBOX_WORKERS` (1–32) or run extra `worker` processes against the same database.
- Deployment settings: `GREYBOX_HOST` (default 127.0.0.1), `GREYBOX_PORT` (4174), `GREYBOX_ALLOWED_HOSTS` (comma-separated `Host` values for a public bind), `GREYBOX_SECURE_COOKIES=1` behind HTTPS, and `GREYBOX_ACCESS_LOG=off` to silence the JSON access log.
- The default database is `.greybox/service.sqlite`. Set `GREYBOX_DB` or pass `--db` to change it. Migrations are transactional. Keep the database on one persistent local volume. Stop the writers before taking a filesystem backup including SQLite sidecar files, or use SQLite's online backup facility.

## Quality and evidence

### Calculated worksheets and saved answers

The [relic-drop example](../examples/relic-drop.json) is a complete loot request. `chancePercent` uses percentages, `attempts` is the observation window, and `guaranteedBy` counts from a fresh counter. The model assumes independent rolls until the hard guarantee. A currency worksheet uses deterministic amounts per completed run.

```json
{
  "mechanic": "economy",
  "current": { "startingBalance": 20, "goal": 100, "earnedPerRun": 15, "spentPerRun": 5, "minutesPerRun": 3 },
  "candidate": { "startingBalance": 20, "goal": 100, "earnedPerRun": 21, "spentPerRun": 5, "minutesPerRun": 3 }
}
```

The example reaches the goal in eight runs under the current rules and five under the candidate. Submit a full scenario for each variation. Saving a worksheet on a revision makes it available to that review's follow-ups. A what-if answer leaves the saved inputs intact.

### Estimate generation cost

Run `node src/cli/unit-cost.mjs REPORT.json --input-rate INPUT --output-rate OUTPUT` against a saved head-to-head report. Supply your contracted rates per million tokens in the same currency, or blended rates if the audit model has different pricing. The calculation includes recorded generation work on failed deliveries. A grader outage still counts an answer that was delivered. The output excludes evaluation judging, hosting and unreported provider charges. It measures one component of the cost of serving a customer.

### Run a playtest

Open `GET /v1/reviews/{id}/playtest-plan?format=txt` after a successful review. Print a copy for the moderator. Keep predictions and prior results out of the participant's view. In a review discussion, “Show me the test for risk 2” retrieves the second finding's instructions locally. The JSON plan uses a zero-based `point` for saving observations. The first card is point 0.

Record a session using `POST /v1/reviews/{id}/playtests`. For example, a team testing a lighthouse game might send

```json
{
  "point": 0,
  "session": {
    "expected": "The boat would reach the west reef before dawn.",
    "action": "The player kept the beam on until the boat arrived.",
    "outcome": "The lamp ran out of fuel before the boat reached the reef.",
    "uncertainty": "We could not tell whether the player saw the fuel gauge.",
    "next": "Ask for a fuel prediction before the next crossing."
  }
}
```

The first three text fields are required. Each accepts up to 220 characters. Submit free-form notes, paired choices and drop cohorts separately. Greybox saves a labeled note so the team's proposal stays distinguishable from the observed result. It appears on the moderator sheet and decision brief. The eight most recent observations carry into a project revision. Omit names and personal details. The moderator sheet contains private studio information.

### Record playtest outcomes

To interpret a behavioral playtest, submit a tally to `POST /v1/playtest/choices`. For example, `{"intended":3,"shortcut":5,"other":1,"unobserved":2}` describes eleven opportunities to choose. Label each opportunity once. Multiple turns by the same person count as multiple opportunities. Use `other` for a distinct observed action and `unobserved` for a missed outcome.

The response gives the counts, lower and upper shortcut shares for those trials, and what ordering is still possible. In the example, five confirmed shortcuts give a lower bound of 5/11. Both missed opportunities could be shortcuts, so the upper bound is 7/11. Both could instead be intended actions, tying the two behaviors. This calculation runs locally without an inference provider. Use `npm run demo:choices` to reproduce it or pass your own tally with `npm run demo:choices -- counts.json`.

For a loot playtest, post a `cohort` alongside the reviewed point to `/v1/reviews/{id}/playtests`. Use distinct players who began with a fresh drop counter on the same scenario. Classify each player once. The attempt window comes from that revision's worksheet.

```json
{ "point": 0, "cohort": { "scenario": "current", "received": 4, "finishedWithoutDrop": 3, "leftEarlyWithoutDrop": 3 } }
```

In this example four of ten players received the item. Three finished the window without it, and three stopped early. Depending on the unknown outcomes of those three, the full-window fraction for this group lies between 40% and 70%. These are bounds due to missing observations. Estimating a population rate also involves sampling uncertainty. The stored observation and bounds carry into discussion, revision context and the exported brief.

Supported standalone questions include “What are the odds of at least one drop in 20 runs at 5% per run?” With a worksheet, ask “What if we guarantee the drop by attempt 20?” or “What if players earn 21 coins per run?” Complex questions sent to a review's discussion use the regular audited answer path. The standalone calculator returns 400 for unsupported wording.

In a review discussion, “Show me the recommended test”, “Show my playtest notes” and “Show me the balance numbers” retrieve the saved record. These requests and supported calculations complete at admission with status 200, review provenance and zero provider calls. They count toward daily submissions. Open-ended questions return a queued job.

Post the [mining example](../examples/mining-routes.json) directly to `/v1/strategy`, or attach it as `context.strategy` when submitting a review. Start at zero currency with 1–30 turns, an unlock costing 1–500, and two to four repeatable actions. Each action supplies its duration in turns, success percentage, and nonnegative integer currency rewards on success and failure. Optional `openingCounts` follow action order. The projection assumes optimal subsequent play. To retrieve the saved calculation, ask “Show me the player strategy” or export the decision brief.

For rhythm or timing-sensitive mechanics, post the [timing example](../examples/rhythm-timing.json) to `/v1/timing`, or attach it as `context.timing`. Each offset is input time minus the intended target time in integer milliseconds, with positive values representing late taps. Match each input to its intended target before submission. The API compares the same 1–2000 recorded inputs under both rules and fits a constant correction within ±500 ms. A fresh recording is needed to evaluate that correction on new inputs. Ask “Show me the timing results” on a saved review to retrieve the worksheet locally.

The API includes a locally authored `nextAction` playtest guide on a review withheld for quality or interrupted by a provider, contract or deadline failure. The failed job retains its error and a null result. The guide can help the designer collect observations while a review is unavailable.

The model extracts a decision anchor and commitments from numbered pieces of the submitted brief. An underspecified concept can return clarification questions before drafting. The writer proposes up to three risks. The service checks quotes, structure, lint, source IDs and known contradictions. A clean draft goes directly to an acceptance call. Other drafts go through the editor. The acceptance call challenges the answer, its experiment and the handling of each requirement. A failed check gives the editor a specific objection. `LLM_AUDIT_MODEL` can select another model on the generator's provider. The default is the generator model.

There are at most two editorial repairs. The final repair asks for the smallest defensible experiment that preserves the designer's premise. Follow-up answers run through the same known-contradiction checks for recommendations before the model audit. A failed check supplies a concrete correction for one retry. Two failed attempts withhold the answer and retain the reasons for the operator. These checks can still miss a poor recommendation.

The [mechanics catalog](../knowledge/mechanics.json) contains eight attributed facts. A reference ID resolves to its canonical game, fact and publisher/developer URL. The model supplies the analogy. When no card fits, the point supplies a falsifiable hypothesis. This distinction lets a designer challenge the reasoning without having to guess where a factual claim came from.

### Plan from a pitch

Run `npm run demo:guide` or send `{"pitch":"Two friends share a tablet. A teammate remembers the route while the driver turns."}` to `POST /v1/playtest/guide`. The endpoint requires authentication, creates no job and uses no model calls. The same guide appears in the review worksheets and in recovery instructions when generation fails.

The local selector has twenty playtest methods. It matches words in the pitch and requirements, offers at most two detailed questions and falls back to a simpler exercise when signals are weak. Check the quoted anchors against the intended design. A method describes a possible experiment. It cannot establish that a feature exists or that players struggle with it.

### Replay player decisions

Choose a target action or a set of acceptable actions for each trial **before** watching the player. Define the outcome separately. For example, in a relay game the designer expects a pass to the open runner. The team can also score by keeping the baton. Ask for a plan before the move, observe the game input, check the actual result and ask what the player thought happened before telling them.

Run `npm run demo:decisions -- decisions.json` or send [the example](../examples/decision-replay.json) to `POST /v1/playtest/decisions`. Supply 1–1,000 rows in `decisions`, within the 64 KiB limit. Each row has four required Boolean fields. Use explicit null for any unrecorded observation. Do not include identifiers.

| Field | True means |
| --- | --- |
| `plan` | The player stated a target action before committing. |
| `move` | The game registered a target action. |
| `won` | The actual success condition occurred. |
| `read` | The player believed they had succeeded. |

Each count gives the minimum and maximum across every possible completion of missing observations. `intendedWin` requires all four fields true. When multiple actions qualify, plan and move can be different members of that set. `misread` compares belief to outcome regardless of the move. A changed plan can explain a mismatch. An alternative win could reveal a creative solution. The checks can overlap and cannot prove causes. The `next` list refers to one-based trial numbers in your input.

To attach results to a successful review, send the same object plus a zero-based `point` and optionally a `note` defining the target to `POST /v1/reviews/:id/playtests`. Submit separately from other measurements. The response includes the replay. Only the summary and note travel into the project, decision brief, recall and revision. Keep the original rows to revisit flagged trials.

### Paired decisions

`GET /v1/reviews/:id/worksheets` returns a local `guide` immediately, including when the review is queued or withheld. Its methods are selected from the submitted pitch and requirements. Treat them as suggestions for collecting evidence. A generated review has its own acceptance checks.

For a decision with exactly two actions, choose two comparable situations with opposite correct moves. Set the targets before testing. Have the same player or team try both. Reverse the order for some participants. If either action could be equally good, use a qualitative note instead.

Post [this fixture](../examples/paired-choices.json) to `POST /v1/playtest/pairs` for a local calculation or run `npm run demo:pairs -- pairs.json`. Each of 1–1,000 rows has the correct sequence in `order` (`AB` or `BA`), and the actual `first` and `second` choices (`A`, `B` or null if missing). The upper bound counts only pairs with no known miss. The breakdown by order can reveal a fixed sequence that looks successful in one order. Success alone cannot prove the cue caused the choice.

To save a result, add a zero-based `point` and an optional `note` explaining what A and B mean to that same body and send it to `POST /v1/reviews/:id/playtests`. The response includes the structured calculation. Greybox stores the summary and note for recall, revision and export. Raw rows stay out of the saved observation. Keep your source data for reanalysis. Submit a drop cohort separately.

### Test player information

Try `npm run demo:cues -- rules.json trials.json` or print just the moderator sheet with `npm run demo:cues -- --plan rules.json`. Omit the filenames to try Beacon Ferry. Use `npm run demo:review -- --cues` to try a mock review and a calculated follow-up.

Send [the rule table](../examples/co-op-signals.json) directly to `POST /v1/cues` or include it in `context.cues`. Use 2–8 actions, 1–8 cues, a possibly empty list of visible cue names, and 2–64 distinct situations. Each situation has a name, a signal per cue in order, an integer score per action from −1,000,000 to 1,000,000 and an optional integer weight from 1 to 100,000 (default 1). Use single-line labels up to 64 characters. Match names exactly. Signal values are case sensitive. The service request limit is 64 KiB.

Model one decision with the same available moves throughout. The player must choose the same move whenever the visible signals match. Scores add across situations. Include any relevant history in the cues. The solver assumes perfect recognition of shown signals and has no model of reaction time, learning or motivation.

- `fixed`, `current` and `all` report weighted totals, means, best actions by group and every minimal cue set attaining that score. An empty set means a fixed move suffices. `perfect` assumes the player knows the exact situation, which may exceed the score possible even with all cues.
- Each `changes` entry toggles one cue from the original table. `lostDependencies` names previously necessary cues that become individually optional. Check `canIgnoreTogether` before dropping more than one. `playtest` identifies a fixed strategy, indistinguishable situations or a switch between moves.
- `GET /v1/reviews/:id/worksheets` includes the full calculation and `cueTrials` even if inference fails. Keep situation names and best moves private. Show only the listed signals. Each entry in `repeats` specifies another condition. Randomize order across participants to reduce learning effects.
- After a successful review, “Which cues matter?”, “What if we hide Navigator call?” and “What if we reveal Auto arrow?” run locally. Each change starts from the original review. The decision brief includes the comparisons. Models receive an explanation that can include situation, cue and action names. The raw signal table stays in the review input.

For an unsaved calculation, post `{"cues": <rule table>, "trials": <array>, "visible": ["Beacon"]}` to `/v1/cues/playtest`, substituting the linked JSON files. For a saved observation, send the following to `POST /v1/reviews/:id/playtests`. It uses the successful review's own rules. Submit each condition separately. Omitting `visible` uses the original visible cues.

```json
{
  "point": 0,
  "visible": ["Navigator call", "Beacon"],
  "trials": [
    {"situation":"West at dawn","action":"Left"},
    {"situation":"East at dawn","action":"Right"},
    {"situation":"West at dusk","action":"Right"},
    {"situation":"East at dusk","action":null}
  ]
}
```

Supply 1–1,000 trials with no player identifiers. Use explicit null for a missing action. The lowest and highest legal scores bound each missing move. All comparisons count each recorded trial once, replacing design weights. Here the score is 32–48 against 16 for the best fixed action and 48 for the best consistent response. `without` compares against the best strategy ignoring each shown cue separately. A lucky guess, trial order or an unlisted signal could beat a consistent strategy. This comparison alone cannot prove attention or causality. Only the summary enters saved notes, recall, revisions and exports. Keep the original rows for reanalysis.

### Replay matchmaking

Run `npm run demo:matchmaking` or supply a trace with `npm run demo:matchmaking -- queue.json`. The [sample](../examples/queue-replay.json) is also a complete body for `POST /v1/matchmaking`. Use the same object in `context.matchmaking` for a project or review. Times are whole seconds since recording started.

- `groupSize` is the number of solo entries needed to start a session, from 2 to 128. Supply up to 1,000 `arrivals` within the service's 64 KiB request limit. Count each requeue as a separate attempt. Each row has `atSeconds`, an optional `pool` label and an optional absolute `leaveAtSeconds` for voluntary withdrawal.
- `current` and optional `candidate` each supply `timeoutSeconds` and `pooling`. Separate queues match only within a label, defaulting to a single pool for unlabeled entries. Shared queues treat all entries as compatible. Use the shared scenario only when those players could reasonably play together.
- Each queue starts empty and forms groups in arrival order. Simultaneous entries use input order. Arrivals match before withdrawals or timeouts at the same second. A simultaneous withdrawal and timeout counts as a withdrawal. At `endSeconds`, a remaining attempt is still waiting. Its wait is elapsed time so far.
- The 90th percentile uses nearest rank across matched attempts only. With no matches it is null. The `gained` and `lost` lists identify one-based input rows. The comparison holds arrival and withdrawal times fixed. Unknown withdrawals stay eligible until timeout or cutoff. Extending a timeout can therefore overestimate how many people would stay. Match formation alone cannot establish that a group finished loading or enjoyed the session.

The model receives a summary. The studio can retrieve individual results at `GET /v1/reviews/:id/worksheets`. “Show me the queue replay”, “What if we merge the queues?” and “What if the queue timeout is 30 seconds?” run locally. Each change starts from the current policy and is included in the exported decision brief. For a brief that explicitly anticipates low public matchmaking participation and supplies no trace, Greybox provides a collection plan.

When upgrading, drain existing workers before switching the API and workers together to `review-v8-probes`. Jobs retain the worker profile they were submitted under. An explicit `LLM_REASONING_EFFORT` forms part of that profile. For service pilots, `--reasoning-effort medium` overrides the local setting. The release gate checks that the two suites used the same generation effort.

Use `node src/cli/backend.mjs diagnose JOB_ID` locally. Provider failures record the stage and a cause such as HTTP status 503 or a timeout, without storing the upstream error body. This detail stays out of the studio's job response.

## Release evidence

Configure a distinct development judge. For a different HTTP provider set its own `LLM_JUDGE_API_KEY`, `LLM_JUDGE_MODEL` and, for a custom endpoint, `LLM_JUDGE_BASE_URL`. The Codex development judge can also be used for evaluation. Run:

```powershell
node src/cli/eval.mjs --suite pitches --modes full
node src/cli/eval.mjs --suite pilot --modes full
node src/cli/release.mjs <pitches-report.json> <pilot-report.json>
```

The initial engineering gate requires all 30 original cases and all six pilot cases to produce audited answers under a matching engine, corpus, model configuration and tone. For each suite the mean score must reach 75/100, mean must-notice coverage 80%, and worst score 60/100, with zero dubious references or hard lint hits. Missing, withheld, stale, mock and self-graded runs fail the gate. The thresholds are engineering targets. Real customer use, measured by whether teams run a proposed experiment and return for another review, is a separate commercial question.

See the [pilot findings](quality-pilot.md) for the measured delivery rate, examples the model grader missed, and the limits of the evidence.

To measure the actual API and worker without a second model grader, run `node src/cli/service-pilot.mjs --provider gemini`. The command submits the six fixed synthetic briefs through the authenticated routes, uses an isolated in-memory database, records terminal results and usage in `reports/service-pilot-*.json`, and exits unsuccessfully if any review is withheld. Omitting the provider runs it on the mock.

Grade that exact delivery later with `node src/cli/grade-pilot.mjs <service-pilot.json> --judge-provider gemini --judge-model <separate-model>`. The grader checkpoints scores and resumes missing grades for the same snapshot, rubric and judge. Each record retains its original delivery state even if the grader is unavailable.
