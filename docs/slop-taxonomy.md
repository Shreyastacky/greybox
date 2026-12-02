# The Greybox Slop Taxonomy

> The rules live in code at [src/taxonomy.mjs](../src/taxonomy.mjs). The linter, the critic and the eval judge all read from that file. This doc explains the thinking behind it. If you change one, change the other.

## The one rule: the Swap Test

**If a piece of advice would still make sense pasted into a critique of a different game, it's slop. Cut it.**

Every other rule is a special case of this one. "Make the core loop more rewarding" fits every game ever made, so it says nothing. "Your repair minigame has no new failure states after night 3" fits exactly one game.

## What counts as slop

| ID | Name | The tell |
|---|---|---|
| S1 | Swap-test failure | Advice that fits any game |
| S2 | Feature-list reflex | "Add crafting / a skill tree / multiplayer / procgen" without tying it to *this* loop |
| S3 | Buzzword fog | immersive, engaging, unique, dynamic, rich, compelling, seamless |
| S4 | Cheerleading | "Great idea!", "lots of potential" (praise instead of evaluation) |
| S5 | Hedge mush | "You might want to consider possibly exploring…" |
| S6 | Breadth over depth | More than 3 points; many shallow ideas instead of a few deep ones |
| S7 | Free lunch | A suggestion that pretends to cost nothing |
| S8 | Unsupported claim | "Players love X" with no real game as evidence |
| S9 | Scope blindness | Ignoring team size, timeline or platform ("solo dev? add online co-op") |
| S10 | Not testable | No cheap, concrete way to check the advice |
| S11 | Priority inversion | Polishing art, UI or monetisation while the core loop is broken |
| S12 | AI-isms | delve, tapestry, "it's not just X, it's Y", elevate, game-changer |

Each category in `taxonomy.mjs` carries a test question, a slop example and a Greybox example. The critic and judge are shown all of them.

## The Greybox output contract

Every critique point must have:

1. **Anchor:** the specific element of *their* pitch it's about.
2. **Problem:** what goes wrong, concretely.
3. **Evidence:** a sourced game mechanic and its specific lesson, or a falsifiable hypothesis the designer can test.
4. **Tradeoff:** what the fix costs.
5. **Fix:** a concrete change, not a direction.
6. **Cheap test:** how to check it in one weekend or less (paper prototype, greybox, 5-player test).
7. **Impact:** high / medium / low, with points ranked by impact.

Each response has **at most 3 points** and **at most 2 clarifying questions**. It names the one thing worth protecting, but only if something genuinely is.

## How slop gets removed (the pipeline)

```
pitch ─▶ extract (design state) ─▶ draft (output contract) ─▶ phrase linter ─▶ critic pass ─▶ phrase linter ─▶ user
```

- The **phrase linter** is deterministic and free. It catches the obvious tells and passes them to the critic as evidence.
- The **critic** runs the Swap Test on every point and checks scope, evidence and priority. It keeps, rewrites or cuts each point.
- The **eval judge** never runs in the product. It scores outputs against the golden set so we can tell whether a change actually made things better.

## Hard vs soft phrase rules

- **Hard:** never acceptable ("rich tapestry", "great idea", "seamless").
- **Soft:** suspicious, and acceptable only if made concrete. "Add co-op" is slop for a solo dev, but it can be the right call for a 4-person team whose pitch is about friendship. The critic decides.

## Known weak spots

- **Hallucinated references.** The service binds cited mechanics to its curated catalog. The critic and acceptance reader still need to check whether the comparison supports the proposed change.
- **The anchor heuristic is crude.** The linter checks word overlap with the pitch. A paraphrased anchor can fail it even when the point is specific; the critic is the real judge.
