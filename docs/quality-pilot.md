# Quality pilot findings

The December 10 [pilot data](../examples/review-pilot.json) and [workbench comparison](../examples/workbench-comparison.json) are included with the project. Earlier report filenames in this history refer to the local evaluation archive under `reports/`.

## Decision probes

The experimental writer failed the release gate. This branch preserves the tested engine and the full independent grades. Both suites ran through the authenticated service with Gemini 3.5 Flash-Lite, medium reasoning effort and the GPT-5.6 Sol development judge. Cases, grading rubric and release thresholds were unchanged.

| Suite | Delivered | Answered generation calls | Mean on deliveries | Mean key risk coverage | Lowest | P95 generation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Development](../examples/probe-pilot.json) | 6/6 | 19 | 86.0 | 100% | 82 | 20.1 s |
| [Wider corpus](../examples/probe-pitches.json) | 28/30 | 134 | 52.2 | 41.6% | 16 | 38.6 s |

The wider mean falls to 48.7 counting both non-deliveries as zero. The blink-tracking review was withheld after the acceptance reader questioned its coverage of missed inputs. The vague RPG brief elicited clarifying questions. The gate counts both as missing reviews. One analogy was flagged because a real co-op mechanic did not justify the claimed network development timeline.

### What changed

For matched briefs the experimental writer combines locally supplied methods with observations about the player's actual decision. When two questions are available, the model can decline either. Every accepted draft and repair still passes the same checks. Other briefs go through the regular drafting route with suggested methods when available. The wider run measures the whole routing system.

| Development iteration | Delivered | Mean on deliveries | Key risks covered on deliveries |
| --- | ---: | ---: | ---: |
| Method suggestions only | 5/6 | 71.0 | 70% |
| Structured examples and model-authored fixes | 6/6 | 79.8 | 91.7% |
| Model-authored pairs with local fixes | 6/6 | 84.0 | 100% |
| Model-authored observations with local methods | 6/6 | 86.0 | 100% |

[Earlier cases and judge comments](../examples/probe-iterations.json) show why an improved score alone was insufficient. One proposed a state hash for a screen-reader user. Another described two different command sequences as identical. The final run limited the writer to describing what to record and predict. It still confused the development team with players on a shared-device brief and speculated about a closing time for a lost-and-found booth.

These are single runs on synthetic pitches. The methods were developed while inspecting the six cases. Matching a phrase can hide the more important problem. A memory-themed map triggered a history test, and a one-jump prototype needed a decision between jumps before any recovery tuning. Future routing should test whether the mechanism actually exists, preserve production constraints as a separate question and compare against the default writer on unseen cases. No customer demand or general competitive lead follows from the development scores.

### Recheck this decision

Run the following from this branch. A nonzero exit is expected because the wider corpus missed the thresholds.

    node src/cli/release.mjs examples/probe-pilot.json examples/probe-pitches.json

## December 12 co-op workflow check

The first two live Beacon Ferry drafts correctly identified the shortcut. Their experiments measured how often the helm repeated or requested a call. A silent player can still use the call. A later run forecast 90 percent compliance with no supporting trials and described the cost of adding the arrow while recommending its removal.

The review pipeline now checks for unmeasured frequencies in predictions, including present-tense claims about trials. For a matching shortcut finding, the server supplies a conditional change, its tradeoff, a prediction and a matched test before audit. This match uses cue names and dependency language. It can miss paraphrases. The separate worksheet is available regardless of that match.

The [last live Gemini run on this synthetic brief](../examples/beacon-ferry-decision.txt) delivered the calculated test and suggested revealing the hint after the player commits. It took three review calls. The arrow follow-up used zero. This was a development example used to adjust the system. The example is neither an independent quality score nor a report of player behavior. The release suites and customer pilot remain separate gates.

## What failed in the original engine

In the saved ten-pitch evaluation, the independent development judge flagged questionable references in nine reviews. All ten had passed hard lint. Examples included an unsupported percentage of platformer development effort and an invented webcam mechanic in a reference game. The same report recorded 73% must-notice coverage. Original evaluation (`eval-2026-11-30T16-56-05.md`)

Greybox now assigns game comparisons to a small catalog of published mechanics. It inserts the source URL and fact itself. When an analogy adds little, the writer can make a falsifiable prediction about the prototype. The acceptance reader still has to judge whether a sourced fact actually supports the proposed change.

## Six synthetic design briefs

The pilot covers a two-person airship, bilingual museum puzzles, screen-reader navigation, a shared-phone kitchen, a climbing wall and a lost-and-found deduction game. They were authored for engineering tests. The airship and museum cases informed prompt revisions, so this is a development suite. None of the cases measures customer demand. [Pilot briefs and expected design risks](../golden/pilot.json)

A four-case engineering run delivered one review. After adding server-resolved pitch quotes and a narrower final repair, a six-case run delivered five. Gemini Flash-Lite graded its own five delivered reviews at a mean 94/100. The withheld case was excluded from that mean. Because the runs were stochastic and used different case sets, the difference in delivery rate cannot be attributed to a single change. Four-case run (`eval-2026-12-01T06-59-10.md`) · Six-case run (`eval-2026-12-01T07-04-03.md`)

### What the high score missed

| Case | Delivered recommendation | Product judgment |
| --- | --- | --- |
| Airship | Replace a missing stranger with a bot and test whether a solo player can finish. | A solo-completion test cannot establish whether strangers will find a partner. Measure real arrival gaps and abandonment separately from two-player coordination. |
| Museum | Keep the primary puzzle logic in English and cut the second-language requirement if translation fails. | The brief requires both languages. Build one working bilingual puzzle and change the clue if the solutions differ. |
| Screen reader | Switch to a visual-only receipt display if the speech wrapper fails. | That abandons the intended player and confuses a custom speech wrapper with screen-reader compatibility. Test a minimal text interface with the target assistive technology. |
| Shared phone | The backend withheld the review after the reader flagged confusion between three players and the development team. | Withholding avoided a misleading answer. It also counts as a missed delivery. |

## Regression evidence

The acceptance stage now checks each explicit or extracted requirement, including the failure branch of the proposed experiment. A separate live replay of the old airship, museum and screen-reader answers flagged the first two and missed the third. The deterministic checks caught the screen-reader fallback and the incorrect solo-team assumption in the museum answer. The current rules also reject an affirmative recommendation to drop a required language. Those regressions are in the automated suite. Their coverage is limited to recognizable language and known failure modes.

An intermediate live service run exercised authentication, job admission, model dispatch, polling and metering. Four of six requests succeeded. One was classified as a provider failure and one was withheld. Durations across all six ranged from 13 to 44 seconds. Inspection of an accepted museum answer found an instruction to cut Hindi in its failure branch. The language-preservation rule was added after that run. Raw service pilot, including unsuccessful jobs and usage (`service-pilot-c52379d5-3c11-463e-b8fc-3d42108457c1.json`)

The service now distinguishes malformed model contracts from transport failures, asks the provider for structured audit responses, and gives the last editor a dedicated one-decision task. Automated tests also cover fallbacks, tenant boundaries, replay, job recovery and durable usage limits. A passing mechanical check establishes that the configured rules ran. The value of the experiment still depends on the quality of its reasoning.

## Latest measured delivery

The next six-case run through the authenticated service delivered the airship, screen-reader, shared-phone and lost-and-found reviews. It withheld the bilingual museum and climbing reviews. All six terminal results took between 21 and 40 seconds. They consumed 45 provider attempts, 83,736 reported input tokens and 18,429 reported output tokens in total. These are observations on one run with Flash-Lite. Service results and per-job usage (`service-pilot-3ed0acb8-6fa0-4677-b972-66867c5aafb0.json`)

The lost-and-found review proposed a concrete paper test: see whether a third customer's statement lets players resolve the first two customers' conflicting claims without guessing. The airship review preserved the two-player premise, but its suggested spectator preview assumes another live flight exists, which is a poor fit for an empty launch lobby. The accepted screen-reader review proposed a blindfolded tester and OS speech synthesis. Those do not verify navigation through a player's actual screen reader. An offline replay confirmed the subsequently added guard flags this exact answer. Delivery on the final guard revision has not been measured across all six cases.

The separate Gemini Flash grading run produced no complete case scores. Four candidate reviews were withheld and the other two cases encountered HTTP 503 from the grader. An attempted regrade of saved outputs using Gemini 2.5 Flash could not run successfully on the configured account. Separate grading now checkpoints each case, so an available grader can evaluate the exact same delivered answers later. Separate-model run (`eval-2026-12-01T11-13-12.md`)

A targeted screen-reader rerun delivered in 13.5 seconds and avoided the blindfold fallback. It nevertheless recommended limiting undo to three moves even though the brief allowed undoing any move. Its extractor had carried forward only team size and timeline. The subsequent engine revision retains explicitly signaled brief conditions even when extraction omits them, and blocks this concrete contradiction. This is a regression fix verified against the saved answer, not another full live benchmark. Targeted rerun (`service-pilot-15edd546-006b-4d45-8969-4a3555e88f7b.json`)

**Release status:** the software is suitable for a supervised pilot. The 36-case release gate has not passed, and there is no external customer retention or willingness-to-pay evidence in these results.

## December 2 comparison and presentation build

The same Gemini Flash-Lite generator answered six synthetic design briefs directly and through Greybox review-v5. The direct prompt asked for the key risk, tradeoff and a feasible test. A separate Codex GPT-5.6 judge graded each output. These cases informed development. The experiment compares two API workflows on this corpus. Full answers, scores, latency and usage (`eval-2026-12-02T12-16-26.md`)

| Measure | Direct Gemini | Greybox |
| --- | ---: | ---: |
| Delivered | 6/6 | 5/6 |
| Mean score on five matched deliveries | 50.8 | 60.2 |
| Mean across all six if a missing answer earns zero | 52.0 | 50.2 |
| Answered generation calls across six requests | 6 | 50 |
| Input and output tokens across six requests | 4,878 | 85,285 |

Greybox won the screen-reader puzzle, climbing and lost-and-found briefs. Direct Gemini won the airship and shared-phone kitchen briefs. Greybox withheld the bilingual museum answer over an unsupported numerical claim. Its delivered reviews had mean must-notice coverage of 50% and a worst score of 43. The release thresholds require all cases delivered, mean score 75, coverage 80% and worst score 60. The current build also lacks a complete current 30-brief release report.

Earlier iterations exposed malformed evidence objects, unnecessary reference-game analogies and repeated editorial failures. The reports retain delivery and grading failures separately. First two-brief comparison (`eval-2026-12-02T06-46-19.md`) · Six-brief development run (`eval-2026-12-02T06-56-52.md`) · Four-brief contract check (`eval-2026-12-02T06-59-54.md`) · Additional four-brief comparison (`eval-2026-12-02T07-05-28.md`) · Pre-schema pilot (`eval-2026-12-02T07-07-27.md`)

The separate Salvage Shift demonstration used five answered model calls for the review and zero for its guarantee-change follow-up. An earlier demo confused attempts with minutes. This build exposes both units and tests the observed mistake in the acceptance path. The saved example gives the correct 42-minute median and 135-minute 90th percentile under the current rule. Its behavioral predictions remain hypotheses. [Live decision brief](../examples/salvage-shift-decision.txt)

## December 10 review experiments

The revised extractor proposes competing player choices tied to quoted rules. When an objection concerns one finding, the editor can rewrite just that finding. The full assembled review still goes back through acceptance.

| Six synthetic briefs, Gemini 3.5 Flash-Lite | Delivered | Answered generation calls | Mean score on delivered reviews | Must-notice coverage on deliveries |
| --- | ---: | ---: | ---: | ---: |
| December 2 comparison | 5/6 | 50 | 60.2 | 50% |
| December 10 targeted editing and grounded player-choice tests | 5/6 | 38 | 67.8 | 70% |

The separate GPT-5.6 judge scored the airship and museum reviews at 81, screen-reader navigation at 55, climbing at 63 and lost-and-found at 59. The shared-phone review was withheld. A separate rerun configured with a stronger final editor delivered a shared-phone review scored at 84. It still predicted an unsupported rate of player behavior. The current guard checks for that form of numerical forecast. The rerun tests one case and cannot replace the withheld case in the six-case comparison.

A broader spot check sampled the fifth, fifteenth and twenty-fifth briefs from the 30-case suite. It delivered the Antarctic survival review and withheld the rhythm and VR reviews over experiments that could not justify their conclusions. These measurements used an earlier revision of the guard. [Recorded pilot answers, usage and independent grades](../examples/review-pilot.json) · [Three calculated workbench cases](launch.md)

Two subsequent six-case delivery trials encountered repeated provider timeouts, HTTP 503s and rate limits. Using Gemini 3.5 Flash throughout delivered one review, with three deadline failures and two provider failures. Using Flash-Lite with Flash configured for the last repair delivered two, with three request-budget failures and one deadline failure. Both used the earlier retry policy. Neither configuration qualified for launch. The current backend limits repeated upstream failures per stage, coordinates configured request spacing across workers, and lets a studio retrieve calculated worksheets during an outage.

## December 12 matchmaking and playtest trials

The airship pitch asks two strangers to play different roles on a quiet launch day. A useful review should separate getting a pair into the game from discovering whether information from one role changes what the other does. Two early attempts with a collection plan were withheld. A targeted review with a separate queue experiment scored 77 and covered both risks, but predicted universal abandonment and invented a three-minute cutoff. A guard then caught an unsupported forecast in the first six-case run. A separate targeted rerun with forecast correction scored 63. It measured communication speed and missed whether the information changed the steering decision.

| Gemini 3.5 Flash-Lite, independently graded by GPT-5.6 Sol | Delivered | Answered calls | Mean on deliveries | Key risks covered on deliveries | Worst |
| --- | ---: | ---: | ---: | ---: | ---: |
| Queue experiment with forecast checks | 3/6 | 48 | 51.7 | 33% | 31 |
| Expanded playtest instructions and revised writing prompts | 6/6 | 37 | 61.2 | 50% | 58 |

The second run delivered in 11.8–46.9 seconds per brief. It produced an unsupported queue prediction, assumed a museum puzzle required natural language parsing, and proposed limiting undo in the screen-reader game. One review copied a general experiment without specifying the in-game decisions to compare. The release gate rejected these results.

The current build keeps detailed instructions in the instant guide, gives the writer shorter hints and removes the experimental writing prompt changes. Replaying the saved answers against the new checks flagged the queue assertion, parsing assumption and undo cap. A correction still goes through acceptance. These offline checks cannot establish that the next live answers will pass. Neither suite has qualified this revision for paid release. [Recorded answers, grades and usage](../examples/matchmaking-pilot.json) · [Calculation comparison and launch criteria](launch.md)

## December 12 structured review preview

The preview requests two independent findings. In each experiment the reviewer has to specify a setup, a contrast, an observation and a decision. The second trial kept that structure through editorial repairs and changed the writing and acceptance instructions. Both used Gemini 3.5 Flash-Lite with medium reasoning effort and a separate GPT-5.6 Sol judge on the six development briefs.

| Trial | Delivered | Answered calls | Mean on deliveries | Key risks covered on deliveries | Lowest |
| --- | ---: | ---: | ---: | ---: | ---: |
| Structured draft | 6/6 | 25 | 60.0 | 58.3% | 27 |
| Structured draft and edits | 4/6 | 26 | 68.25 | 62.5% | 63 |

The second kitchen review caught both dictation and downtime, scoring 82 after the first scored 27. The airship review dropped from 82 to 63 because its proposed warning could bypass the teammate whose contribution it aimed to test. The museum job failed after repeated provider errors. The lost-and-found answer was withheld. Counting missing deliveries as zero, the second trial averaged 45.5 across all six. These are single observations with multiple variables changed. Neither trial passed the release gate. The default branch retains the earlier writer.

[Case-level evidence and full delivered answers](../examples/structured-pilot.json) · [Preview branch](https://github.com/Shreyastacky/greybox/tree/codex/structured-playtests)
