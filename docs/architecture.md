# Greybox architecture

Greybox is one service. The web studio and integrations share an HTTP API and SQLite database. The worker and the standalone evaluation tools call the same critique engine. [backend.md](backend.md) covers operating the service: API reference, limits, quality gates and release evidence. This document covers how the pieces fit.

## System

```mermaid
flowchart LR
    Browser["Web studio (web/)"] -->|session cookie + CSRF header| API
    Integration["Integrations"] -->|Bearer studio key| API
    subgraph Service["node src/cli/backend.mjs"]
      API["HTTP API<br/>router · auth · static · SSE"] --> DB[("SQLite (WAL)<br/>projects · jobs · playtests<br/>feedback · sessions · usage")]
      Workers["Workers × N"] -->|lease, reserve, finish| DB
      Workers --> Engine["Critique engine<br/>extract → draft → gates → audit or edit"]
      API --> Mechanics["Local calculations<br/>progression · strategy · cue visibility · timing · matchmaking · playtest outcomes"]
      Engine --> Mechanics
    end
    Engine --> Provider["Model provider<br/>(Gemini, Groq, OpenRouter, custom)"]
    API -. "progress events" .-> Browser
```

| Layer | Source | Responsibility |
| --- | --- | --- |
| Entry point | `src/cli/backend.mjs` | `studio`, `serve`, `api`, `worker` and admin commands. Validates configuration, starts the API and N workers, shuts down gracefully. |
| HTTP | `src/service/api.mjs`, `router.mjs` | Route table, request IDs, JSON access log, security headers, DNS-rebinding guard, error mapping. |
| Auth | `src/service/auth.mjs` | Bearer studio keys for integrations; HttpOnly SameSite=Strict session cookies for the browser; CSRF header plus same-origin check on cookie writes. |
| Live progress | `src/service/events.mjs` | Server-sent events per job, read from the database, so they work across processes. |
| Web assets | `src/service/static.mjs`, `web/` | Serves the studio with a strict CSP; client routes fall back to `index.html`. |
| Job admission | `src/service/admission.mjs` | Owns request identity, revision eligibility, prompt context and tenant limits. Each submission commits under one SQLite write lock. |
| Project reads | `src/service/project-reader.mjs` | Loads the board in one statement. Groups jobs and playtests for the project timeline within one read snapshot. |
| Balance and discussion | `src/balance.mjs`, `src/balance-question.mjs`, `src/recall.mjs` | Computes worksheet results and answers explicit retrieval and tuning questions within the admission transaction. A standalone calculation runs synchronously. |
| Player strategy | `src/strategy.mjs`, `src/strategy-question.mjs` | Uses dynamic programming over remaining turns and currency required. Reports optimal openings, contingent moves and changes under one proposed rule edit. |
| Player information | `src/cue-analysis.mjs`, `src/cue-playtest.mjs` | Groups situations by visible signals for each cue subset. Finds the best action per group, including ties. Compares observed play with fixed moves and strategies that ignore each cue on the same trials. |
| Input timing | `src/timing.mjs` | Replays matched taps against two windows. An interval count finds the constant calibration that recovers the most hits on the supplied recording. The review model sees aggregate results. |
| Matchmaking | `src/matchmaking.mjs` | Sorts join and exit events for a FIFO replay under each policy. The review stores its trace locally. Model calls receive the summary. |
| Player observations | `src/paired-playtest.mjs`, `src/choice-evidence.mjs`, `src/playtest-cohort.mjs` | Bounds outcomes when a decision or reward observation is missing. Paired tests retain the order of the two targets in the summary. |
| Decision replay | `src/decision-replay.mjs` | Tries up to 16 possible completions per trial. A check is confirmed when every completion satisfies it and possible when any completion does. No dependence assumptions across players are needed. |
| Instant playtest guide | `src/playtest-guide.mjs`, `src/decision-probes.mjs` | Matches the brief to reusable experiments, preserves the exact matched words and prints a moderator sheet without queuing a review. |
| Team handoff | `src/decision-brief.mjs`, `src/playtest-plan.mjs` | Exports an accepted review as a decision brief or moderator sheet from a consistent database snapshot. Session observations use the same history as free-form notes. |
| Storage | `src/service/database.mjs`, `src/service/migrations.mjs` | Owns transactions, schema upgrades, worker leases, metering, feedback, playtests and sessions. |
| Execution | `src/service/worker.mjs` | Claims one job, runs it under a deadline and call budget, publishes a result or a clear terminal state. |
| Engine | `src/pipeline.mjs`, `src/quality.mjs`, `src/commitments.mjs`, `src/lint.mjs`, `prompts/` | Writes and checks the critique. Shared with the evaluation harness. |
| Evaluation | `src/eval.mjs`, `golden/`, `src/release.mjs` | Offline quality measurement and the release gate. Never in the request path. |

There are no runtime package dependencies: Node 22.13+ built-ins only (`node:http`, `node:sqlite`, `node:crypto`).

### How player information reaches a review

The validated cue table stays in the tenant's review input. At most 256 subsets of eight cues are evaluated over 64 situations and eight moves. Removing a cue can only merge groups, so a subset is minimal when it achieves the target and every single removal loses points. An indistinguishable group may need more than two situations to establish that no action works in every case.

The writer and auditor receive a short explanation with scores and named trial cases. When a finding explicitly describes a dependency on a named shortcut, the engine can substitute the calculated trial before audit. The worksheet and moderator sheet use the local table for the actual signals. Replay uses observed frequencies and keeps only a summary when the team saves a result. The next revision can use that summary even when the team changes its rules.

## Data model

```
tenant (string, from a studio key or session)
 └─ project ── title, archived, updated
     └─ review job (revision 1..n) ── brief payload, state, result, error, usage
         ├─ question jobs ── question, answer
         ├─ playtests ── point index, note
         └─ feedback ── used | testing | discarded, note
```

- A **project** is a chain of review jobs. Each revision's parent is the previous successful (or needs-input) review, so feedback threads forward.
- When a revision is admitted, the server composes context notes from the project's last eight **playtests** and the previous review's **feedback**. The API accepts a fixed set of brief fields and the server supplies the notes. Questions use the latest eight playtests for their review, the saved feedback and up to four previous answers. The timeline keeps the full observation history.
- A **job** is the unit of work and the unit of metering. States: `queued → running → succeeded | needs_input | failed`. Failed jobs carry an error code and never publish a partial answer.
- Every tenant-facing query filters by tenant. A missing row and another tenant's row both return 404.

## Request lifecycle: a review

1. The browser posts `/v1/projects` (or `/revisions`) with an `Idempotency-Key`. The API validates the brief, checks quota, and creates the project and the queued job in one transaction. A matching retry returns the original job and current project state, even after a rename or archive. A key reused for a different operation, target or brief returns 409. Both review endpoints check the same project head before admitting new work.
2. The browser opens `/v1/jobs/{id}/events`. The stream reports each pipeline stage (`extract`, `draft`, `critic`, `repair`, `audit`) as workers reserve model calls.
3. A worker leases the job, runs the engine under a four-minute deadline and a twelve-call budget, and commits the result only if its lease is still valid.
4. The stream sends `done` with the full job, and the studio re-renders the project.

The extractor ties competing player behaviors to source quotes. The writer receives these hypotheses, up to two relevant playtest methods and up to two matching catalog facts. The acceptance reader can approve a clean draft directly. An objection limited to particular points sends those findings to the editor, and the backend merges the replacements at their original positions. Global objections trigger a full edit. Every assembled candidate must clear the original checks and audit. An operator can select a separate model for the final attempt.

Each worker reserves provider request slots against the shared database. A job waiting for a slot keeps its lease and deadline. Provider and model token receipts are recorded per attempt. A separate authenticated worksheet read serves a designer's calculations while a review is queued or if it fails. The decision export includes the accepted review, its playtest evidence and the calculated variants explored for that revision.

## Web studio

`web/` is a dependency-free ES-module app: `api.js` (fetch, CSRF header, idempotency keys, event streams), `dom.js` (text-only rendering, so model output can never become markup), `components.js` (Idea Card, Idea HP, intensity dial, stage tracker) and one module per view (`board`, `compose`, `project`, `signin`).

Design language: warm level-editor greys on a 24px grid, one orange accent, Space Grotesk for text and JetBrains Mono for labels, and the grey cube with an orange face. Light and dark themes follow the system, with a manual toggle.

**Idea HP** is a deliberate game-feel visualization, not a quality score. Each high-impact risk deals 30 damage, medium 18, low 10. A revision that resolves risks "heals" the idea, and the verdict shows the change since the previous revision.

## Security posture

- Studio keys and session tokens are stored only as SHA-256 digests. Keys never reach the browser.
- Cookie sessions are HttpOnly, SameSite=Strict and expire after 30 days. Set `GREYBOX_SECURE_COOKIES=1` behind HTTPS. Revoking a tenant ends its sessions.
- Browser writes require `X-Greybox-CSRF: 1` and a same-origin `Origin`. No CORS is ever granted.
- One-time sign-in links (`/auth/local`) expire after 10 minutes, work once, and the code is never written to the access log.
- On a loopback bind, any `Host` other than localhost is refused (DNS-rebinding protection). For a public bind, set `GREYBOX_ALLOWED_HOSTS`.
- Pages are served with a strict CSP: no inline scripts or styles, no third-party scripts. Fonts come from Google Fonts.

## Verification

- `npm test` covers the engine, linter, release gate, tenant isolation, idempotency, quotas, leases and recovery. Regression tests also cover upgrades from schema versions 4 and 5, retrying a revision after archival, projects and revisions, playtests and carried-forward context, sessions, CSRF, one-time links, live progress streams, static serving and the host guard. The end-to-end suite runs the worker against a fake OpenAI-compatible provider, so the real wire format is exercised.
- `npm run studio:mock` runs the full product with the simulated model.
