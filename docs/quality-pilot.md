# Quality pilot findings

The December 10 [pilot data](../examples/review-pilot.json) and [workbench comparison](../examples/workbench-comparison.json) are included with the project. Earlier report filenames in this history refer to the local evaluation archive under `reports/`.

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

## December 11 player-choice preview

The preview links a proposed player shortcut to the actual review passage that addresses it. A team can log opportunities from its own prototype and bring the observed counts to its next revision. Integration tests exercise creating a review, recording a choice, correcting it, replaying a write, exporting the result, asking a follow-up and revising the project.

The shared-phone kitchen illustrates why we still need independent review. An early targeted run scored 73/100 and covered both required risks, but asked two students to test a three-player interaction. The later six-brief run specified three players and one phone. Its experiment still counted whether people spoke. A single player could dictate the entire game and pass that test. The judge scored that answer 41/100.

| Six-brief Flash-Lite run | Delivered | Mean on deliveries | Mean coverage on deliveries | Answered generator calls |
| --- | ---: | ---: | ---: | ---: |
| Earlier targeted-editing build, December 10 | 5/6 | 67.8 | 70% | 38 |
| Player-choice preview, December 11 | 3/6 | 49.0 | 16.7% | 52 |

The preview delivered the museum, kitchen and lost-and-found cases. It withheld the airship, screen-reader and climbing reviews after revision. Its three delivered scores were 43, 41 and 63. On the separate furniture-moving brief, adding a verified comparison and prompting for local or online scope moved the independent score from 51 to 53. An attempted stronger-model replay of the kitchen and screen-reader briefs received HTTP 429 before either produced a draft.

Keep this engine in preview. Its next acceptance test is whether the proposed observation can distinguish success from a plausible false positive such as one player making everyone's decisions. A paid release still needs complete passing results on both suites and evidence of repeat use by real teams. [Case outcomes, runtime and judge summaries](../examples/player-choice-pilot.json)

Two targeted replays then tested giving the final editor the complete experiment and earlier objections. The first delivered a screen-reader review scored at 57 and failed to extract the airship brief. With source IDs constrained in the extraction schema, both briefs reached acceptance, and both were withheld. These two cases do not provide a new six-brief score. The standalone playtest tally works without generation or grading.
