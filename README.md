# Playable Lab · Harbor Signal

A small applied-AI case study: a creative brief becomes game concepts, a playable Tray Match board, a mechanical verification, a bounded repair and reference-guided artwork.

Author: **Yasin Pasaalioglu** · [yasinpasaalioglu.com](https://yasinpasaalioglu.com) · [github.com/sculptuscode](https://github.com/sculptuscode)

![Harbor Signal](docs/harbor-signal.png)

## Two layers

| | `site/` | `live/` |
| --- | --- | --- |
| Purpose | The demo you can play | Engineering code to reproduce the pipeline locally |
| Runtime | Static files, any file server | Node.js |
| Model calls | None. No API, no credentials, no model client | Off by default. Opt-in Vertex AI adapter |
| Contents | Harbor Signal, recorded replay, offline Studio, engine and verifier (BFS) | Vertex adapter, budget ledger, local server, evaluation harness |

## Run the static site

```sh
python3 -m http.server -d site 8000
```

Open http://localhost:8000. All paths are relative, so `site/` also works when hosted under a sub-path.

- `index.html` is the overview with the playable **Harbor Signal** board. Match three amber lenses to light the beacon and release the sealed shutters, then clear the remaining sets.
- `lab.html?replay` is the recorded **Lantern Wax Seal** run. Switch between *Controlled fault* and *Verified repair*, inspect the checks, the brief, the three competing concepts and the generation trace.
- `lab.html?studio` is the **offline Studio**. It walks Brief → Concepts → Playable → Verification → Final with saved fixture data (Orchard Sort).

![Lantern Wax Seal replay](docs/replay.png)

Opening `index.html` directly from disk does not work, because browsers block ES modules on `file://`.

## What is real and what is authored

| Piece | Source |
| --- | --- |
| Lantern Wax Seal concepts, board and rules | Recorded Vertex AI run (Gemini 4 Neon, structured JSON output) |
| Pear → locked plum trigger | `planted fault`: a controlled regression inserted on purpose to exercise repair. Not a model error |
| Verifier call and one-rule repair | Recorded Vertex AI run. The model was required to call `verify_current_prototype`, received the local verifier's result and returned a structured patch |
| Replay background and visual QC | Recorded Vertex AI run. Nano Banana 3 generated a 1K reference-guided background after verification passed. Neon reviewed it against the reference |
| Harbor Signal | Authored showcase for the portfolio on top of the recorded board and rule: maritime names, lighthouse scene (built-in ImageGen tool), interface and motion |
| Orchard Sort and Studio | Offline fixture. No model calls |

`site/night-market-replay.json` holds the original inputs, concepts, the pre-repair and repaired boards, every check, the patch, model receipts (model, thinking level, token usage, response IDs) and the generated background with its reference and output fingerprints. The background keeps its Google C2PA provenance manifest.

## Architecture

- `site/engine.mjs` is the single Tray Match engine: four tile kinds, sealed tiles, and three rule effects (unlock, return the oldest stray tile, or both). The browser, the replay and the verifier share its state/action transitions. Its `verify()` runs a capped breadth-first search over game states and checks the data contract, the stated trigger and effect, state invariants, that the rule fires and that a clear path exists. On the recorded fault it explored 248 states and found no unlock and no clear path. After the repair it explored 470 states and cleared the board in 12 taps.
- `live/vertex.mjs` is the Vertex AI adapter: structured output, one native function call for verification, reference-guided image generation and visual review.
- `live/budget.mjs` reserves an upper cost estimate in an append-only ledger before every request and refuses requests past a hard $10 cap.
- `live/server.mjs` is a local server bound to `127.0.0.1`. It serves `site/` and exposes JSON endpoints for the adapter.
- `live/evaluate.mjs` compares three memory conditions on the frozen briefs in `live/held-out.mjs`.

## Offline tests

Tested with Node.js 24. No network access, credentials or packages are needed. Run from the repository root:

```sh
node --test test/*.test.mjs
node live/evaluate.mjs
```

The tests replace `fetch` with recorded-shape mock responses. `node live/evaluate.mjs` is a smoke test of the harness with fixture outputs; its scores say nothing about model performance.

## Live layer (optional)

```sh
node live/server.mjs
```

Without further setup the server only serves the static site, and every model endpoint answers `403`. The browser UI in this repository contains no model client, so live requests go through the JSON endpoints or `live/evaluate.mjs --vertex`.

Vertex calls stay disabled until all of these are set:

1. `DEMO_A_ALLOW_VERTEX=1`
2. `DEMO_A_CREDIT_CHECKED=1`, after you have checked your own billing setup
3. `GOOGLE_CLOUD_PROJECT`, `DEMO_A_ACCESS_TOKEN` and `DEMO_A_BUDGET_FILE` (your ledger path)

Calls are billed to your own project. Model availability and prices may have changed since the recorded run, so check them before enabling anything. `live/evaluate.mjs --vertex` also needs your own trial notes, exported from your runs; the original notes are not included.

## Evaluation and limits

- **A5: HOLD. A limited, inconclusive pilot.** Three frozen briefs were each to be run with memory off, memory on (up to two relevant prior trial notes) and full context. 6 of 9 cells completed; 3 ended in HTTP 429 and no brief completed all three conditions. Memory off passed 3/3, memory on 2/3, full context 1/3, counting failed requests as not passed. All six completed runs passed their mechanical checks. The completed comparisons show no mechanical improvement from memory, and memory off already passed every case, so this metric has a ceiling effect. No independent human rating of creative quality was done.
- This is one engine with one data schema. It does not demonstrate general playable generation, free-form code generation, autonomous tool selection, discovery of a natural model error, or a verified improvement in creative performance.
- Hosting `site/` statically does not prove a production AI backend. The live layer is a local, single-user tool.

Raw results: `evidence/vertex-held-out.json`. Recorded concepts and boards: `evidence/live-playables.json`.

## Cost

From `evidence/cost-summary.json`:

- **$0.354758**: gross usage at published on-demand list prices for the 18 metered requests in the project, including the memory pilot.
- **$5.239595**: reservations retained for 52 rate-limited (HTTP 429) requests. Reservations are an upper-bound guard, not charges.
- **$5.594353 / $10**: the total counted by the budget guard against its hard cap.

The cloud invoice and any credit offsets have not been reconciled.

## Licence and notices

The original source code is MIT licensed, see [LICENSE](LICENSE). The licence does **not** cover the images or the recorded model outputs; see [NOTICE](NOTICE).
