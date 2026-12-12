# Greybox pilot

Greybox helps a small game team decide which mechanic to prototype or change at its next design meeting. Bring one playable decision, its rules and any recorded playtest outcomes. The useful output is a decision someone can act on and revisit after players try it.

## A meeting you can demonstrate

| A designer asks | What the backend delivers | How to try it |
| --- | --- | --- |
| Does a hint make a co-op role optional? | Greybox finds the shortcut, selects situations requiring opposite moves and prints the exact signals to show with the teammate present, absent and replaced by the hint. | Run `npm run demo:cues`, then `npm run demo:cues -- --plan`. [Record the trial results](backend.md#test-player-information). |
| Does the player follow a clue or always make the same move? | A paired test shows two confirmed successes in six pairs and at most three after allowing for missing choices. The result separates fixed moves, reversed choices and incomplete trials. | Run `npm run demo:pairs` and [save an observation](backend.md#paired-decisions). |
| Would combining queues help everyone? | In the seven-entry example three attempts gain a match and one loses a match. The replay gives the affected entries and their wait times. | Run `npm run demo:matchmaking` or submit a [queue trace](../examples/queue-replay.json). |
| Would a player chasing an unlock take the same route as someone farming currency? | Optimal openings for both goals, the next move after success or failure, and an estimated outcome for an observed mix of opening choices. | Run `npm run demo:strategy`. Ask a review with this scenario “What if Deep vault succeeds 20% of the time?” to see which opening changes. |
| Would a guaranteed drop help the players who wait longest? | Median and 90th-percentile waits in attempts and minutes under the original and proposed rules. | Run `npm run demo:balance`. In the example, a guarantee on attempt 20 preserves the median and saves 75 minutes at the 90th percentile. |
| Three testers left early. What can we conclude from this build? | A range for the cohort, separate counts for completed and incomplete sessions, and a rule contradiction when someone completes a guaranteed window empty-handed. | Run `npm run demo:review` for a mock design meeting, or send the counts to `POST /v1/balance/playtest`. A saved playtest travels with the team's decision brief. |

## Co-op comparison

On [Beacon Ferry](../examples/co-op-signals.json), all three systems recognized that the arrow makes the navigator optional. Greybox and direct GPT-5.6 Sol matched all nine fields. Gemini 3.5 Flash-Lite matched three, reporting 8 instead of 72 for the fixed move and 56 instead of 120 for the current rules. [Recorded answers](../examples/workbench-cues.json) · [Full review and limitations](quality-pilot.md#december-12-co-op-workflow-check)

The two Greybox loopback calls took 17.0 and 18.8 ms with no model. Direct Gemini took 1.17 seconds. Direct GPT took 13.15 seconds including development CLI startup. This separate fifth case used the same scoring method as the four below. Run `node src/cli/compare-workbench.mjs --case co-op-signals` to isolate it. The harness now also checks [player decisions](backend.md#replay-player-decisions), for six local cases in total.

For a pilot, demonstrate three differences that the team can inspect directly. Change one cue without rewriting the brief. Take a calculated moderator sheet into a playtest even during a model outage. Bring back incomplete trials and see whether every plausible score beats the best fixed move on the same situations. The comparison measures calculation accuracy and elapsed time. It does not establish that other products lack these workflows.

## Four-case comparison

Greybox and GPT-5.6 Sol each matched the answer key on all four fixed cases. Gemini 3.5 Flash-Lite matched one. In the December 12 runs, Greybox processed each example locally in 3.5–29.6 ms with zero model calls. Direct Gemini API requests took 0.98–4.12 seconds. Direct GPT calls through the development CLI took 9.99–16.94 seconds including startup. Timings describe the tested interfaces.

| Design question | Greybox and direct GPT | Direct Gemini |
| --- | --- | --- |
| Who gains or loses when two queues merge? | Three gain a match and one loses a match. | Reported zero changes. |
| Which opening maximizes unlock probability? | Crystal vein, 80.5%. | Deep vault, 35%. |
| How does a guarantee change the 90th percentile? | The wait drops from 135 to 60 minutes. | Correct on all requested fields. |
| Does an empty completed reward window contradict a guaranteed drop? | Yes, even with other sessions unfinished. | Returned the right range and missed the contradiction. |

Each direct model received the same rules, data and requested fields without calculation tools. The harness checks every requested answer against a fixed key. These are single runs on synthetic examples. Open-ended advice and repeat customer use require separate evaluation. [Recorded answers](../examples/workbench-four-cases.json) · [Harness](../src/cli/compare-workbench.mjs)

## Earlier three-case comparison

The shipping backend also interprets playtest choice counts. Run `npm run demo:choices` to see whether missing observations could reverse an apparent preference for a shortcut. This calculator has local regression and HTTP tests. The comparison below covers the three earlier workbench scenarios.

These are three fixed synthetic cases. The harness calls the authenticated Greybox HTTP API over loopback and sends the same scenario data, assumptions and requested fields to a plain Gemini 3.5 Flash-Lite API call. The direct model gets no calculator or other tool. This measures the complete workflows, including the network trip for Gemini. The answer key uses the supplied rules. Numerical tolerance is 0.0005, and each requested field must pass.

| Case | Greybox | Direct Gemini, complete run |
| --- | --- | --- |
| Two-turn mining routes | Crystal vein gives an 80.5% unlock chance. Deep vault maximizes expected currency at 12.6. | Chose Deep vault for the unlock at 35%, and Crystal vein for currency at 8.8. |
| Independent 5% drops, three minutes per run | The 90th-percentile wait is 135 minutes. | Returned 138 minutes. The other three fields matched. |
| Ten playtesters, one missed a guaranteed drop | Six successes and three early exits give a 60–90% range. The completed miss contradicts the rule. | Returned the same bounds and configured probability but classified the completed miss as consistent with the rule. |

In the complete run, Greybox took 4.5–26.2 ms across the three local calls. Direct Gemini took 0.92–4.06 seconds. An earlier run also missed the adaptive strategy and percentile calculations. Its third request hit the provider rate limit and provided no answer to grade. Both runs used the same cases.

GPT-5.6 Sol also answered all three cases correctly in a separate run. Greybox matched its accuracy on these fixtures with zero model calls. Local requests took 5.3–32.5 ms, and the GPT development CLI took 8.94–17.20 seconds including startup. Those times are specific to these two interfaces. Claude, the consumer chat apps and tool-enabled game-design competitors remain unmeasured.

Run `node src/cli/compare-workbench.mjs` to verify the local answers, or add `--direct --provider gemini` with a configured API key to repeat the Gemini comparison. The GPT comparison used `--direct --provider codex --codex-model gpt-5.6-sol` with a signed-in development CLI. The harness saves each answer, field disagreements and elapsed time in `reports/`. [Comparison code and answer key](../src/cli/compare-workbench.mjs) · [Recorded answers from all three runs](../examples/workbench-comparison.json)

## Pilot operation and release decision

1. Start the studio with a service API model, issue a separate studio key for each team, and configure daily and pending-job limits. For a network deployment, terminate TLS at the proxy, configure allowed hosts and secure cookies, and run workers against the same durable database. [Operator guide](backend.md)
2. Ask each pilot team to bring one upcoming decision. Record the pitch, run the review, and capture which recommendation they tested, changed or rejected and why. Ask them to return with the playtest observation for their next revision.
3. Track delivered, withheld and failed reviews separately. Include failed generation work in cost per delivered answer. Record time until the designer receives a usable answer. Compute price and margin using actual provider billing and observed repeat usage. [Evaluation commands](../README.md)
4. Require the full 30-brief corpus and six-case development pilot to pass the existing independent quality gate for the exact engine and model configuration. The gate requires every case to deliver, mean score at least 75, mean must-notice coverage at least 80%, worst score at least 60 and zero dubious references or hard lint hits. [Gate implementation](../src/release.mjs)
5. A public paid launch still needs evidence from real teams that they return for another design decision and will pay at a price that covers delivery. The fixed calculations are ready to demonstrate. Open-ended design advice remains under supervised evaluation. [Review pilot findings](quality-pilot.md)

### Reproduce the review gate

Run both suites against the same generator and final editor. Each service run creates a separate local database in memory and saves a report under `reports/` after each terminal job. Use the two paths printed by the service runs as inputs to the grader. Use the grader's two output paths as inputs to the gate.

```powershell
$runDir = Join-Path 'reports' ([guid]::NewGuid().ToString())
foreach ($suite in 'pilot', 'pitches') {
  $suiteDir = Join-Path $runDir $suite
  node src/cli/service-pilot.mjs --suite $suite --provider gemini --out $suiteDir
  $snapshot = Get-ChildItem -LiteralPath $suiteDir -Filter 'service-*.json' -ErrorAction Stop | Select-Object -ExpandProperty FullName
  node src/cli/grade-pilot.mjs $snapshot --judge-provider codex --judge-model gpt-5.6-sol --out $suiteDir
}
$grades = @(Get-ChildItem -LiteralPath $runDir -Recurse -Filter 'grades-*.json' | Select-Object -ExpandProperty FullName)
node src/cli/release.mjs @grades
```

Use a separate signed-in development judge for this protocol. A grading outage can be retried on the same saved report. A withheld review stays withheld in that run. Any later rerun or model change gets its own result.

For a full suite, the grader can start as soon as the first delivery reaches disk. Add `--follow` at the end of the grading command to score new rows as they arrive. Use one fresh directory per run. The grader refuses to continue if earlier rows or run settings change, and stops after five minutes without a new delivery. To resume, repeat the same command with the same file. Omit the flag for a fixed subset. A partial report cannot pass the release gate.
