# Inquiry Engine

An open, domain-neutral pipeline for exploring questions through perspective discovery, divergent ideation, counterfactual simulation, falsification and prospective experiments. Inspired by Synapse Factory and Research Factory, REHT Research Group.

**Simulation is not evidence.** Model-generated scenarios are hypotheses, not observed outcomes. The CLI does not execute experiments, certify conclusions or claim independent respondents. User-supplied observations are explicitly unverified. Feedback to creative generation consists of hypothetical consequences and open questions, not scores or rejection. A receipt records request and response hashes, model identity and lineage. It is an integrity check, not a signature or scientific validation.

## Start here offline

With Git and Node.js 22+, run this from a clean checkout of the [v0.1.0 source release](https://github.com/rrglab/inquiry-engine/releases/tag/v0.1.0). No package install, credentials or network calls are needed after cloning.

```sh
git clone --branch v0.1.0 --depth 1 https://github.com/rrglab/inquiry-engine.git
cd inquiry-engine
npm test
```

These tests use synthetic fixtures; they do not evaluate a live model or establish real-world outcomes. **AI agent?** Read [AGENTS.md](AGENTS.md) for the offline entry point and handling rules.

## Optional live model run

Run this only after approving the provider, data and call budget. The selected endpoint receives the question, context and intermediate outputs. Use a trusted provider and non-sensitive inputs. Calls may incur charges.

```sh
export INQUIRY_BASE_URL=https://your-openai-compatible-provider/v1
export INQUIRY_MODEL=your-model
export INQUIRY_API_KEY=your-key # if required
printf '%s\n' '{"question":"How could a small library reduce book loss without surveillance?","cycles":1,"maxCalls":15}' > input.json
node cli.mjs input.json run-001
```

The endpoint receives the question, context and intermediate outputs; use a trusted endpoint and do not supply sensitive data. One cycle uses 10–13 model calls. The program stops on malformed outputs or budget exhaustion; no fake fallback. `run.json` holds the trace and `handoff.json` carries the speculative ideas for a separate evaluator. Additional cycles and prior receipts (`priorRun` in the input) permit iterative investigation. Real experiments and observation collection remain external. Prediction registration and comparison with external measurements are available (see below). Empirical validation of the method itself remains open.

MIT license. Contributions welcome.

## Numerical scenarios and calibration

An optional `numericalScenarios` array accepts the existing `parallel-futures.v1` schema (see `examples/numerical.json`). The simulator propagates explicit assumptions, additive effects and seeded uncertainty. It is a scenario calculator, not a learned world model. Scores are not returned to the creative stages.

Register predictions *before* collecting measurements:

```sh
node calibrate-cli.mjs freeze run-001/run.json predictions.json registered.json
node calibrate-cli.mjs compare registered.json observations.json comparison.json
```

`predictions.json` is an array of `{ "testId": "<id from run.json>", "metric": "loss", "unit": "books", "predicted": 12, "tolerance": 2 }`. The observations array contains `{ "testId": "<same id>", "metric": "loss", "unit": "books", "measured": 15, "source": "<measurement record>", "observedAt": "<ISO timestamp>" }`. Registration and source claims are user-supplied, not independently verified. Missing measurements are reported and units must match. The comparison records errors; it does not establish a causal mechanism or automatically retrain a model.

## Research directions

Compare against a single-agent baseline with matched compute budgets; measure novelty, diversity, testability, calibration and verified downstream utility. Investigate when counterfactual simulation adds value over direct ideation, and whether this transfers across domains. The current software tests exercise the pipeline, not those research hypotheses.

## Research evidence

[Simulation ablation pilot results](research/simulation-ablation/RESULTS.md): prospective synthetic comparisons, full raw records, null and failure outcomes. No efficacy claim.

- [Sequential dynamic simulation experiments and raw results](research/dynamic-simulation/RESULTS.md) — four exploratory cohorts, including failure records.

## Open-ended simulator discovery

Do not start with a preferred outcome. Use an existing executable simulator, vary factors, observe its numeric outputs, nominate unexpected factor interactions, freeze the resulting hypotheses, then challenge them on disjoint seeds. This is complementary to the reasoning pipeline and is not an optimizer.

The domain-neutral `discovery.mjs` API and `inquiry-discover` CLI accept complete two-level factorial observations: `{simulatorId, factors: {factorName: [low, high], ...}, rows: [{seed, cell, metrics: {anyObservable: number, ...}}, ...]}`. Factor insertion order defines the cell bitmask; `factorial(factors)` generates cells. Supply at least two seeds per split; every seed needs every cell. Include time-window summaries or other observed features in `metrics`, not a chosen target. The API discovers pairwise interactions, including sign reversals, and emits a digest-sealed hypothesis receipt. It refuses overlapping seeds or mismatched factors/metrics during validation.

```sh
node discovery-cli.mjs discover discovery-observations.json frozen.json
# Freeze the receipt before executing unseen simulator seeds.
node discovery-cli.mjs validate frozen.json holdout-observations.json validation.json
```

This is bounded discovery: unknown effects within the chosen intervention and observation spaces, not unknown physical laws. Replication in the same simulator is not external evidence or proof of mechanism. The caller must preserve source identity, run provenance and holdout isolation; a digest is not a trusted timestamp. See `research/open-discovery/PROTOCOL.md` for a real multi-agent society pilot.

- [OPEN-DISC-01: simulator-driven discovery and holdout results](research/open-discovery/RESULTS.md) — existing agent society, no predefined target outcome.

## Socratic inquiry with executable worlds

`runSocratic` in `socratic.mjs` and the `inquiry-socratic` CLI implement a recursive question–challenge–intervention–observation–revision loop. Each round challenges an assumption, proposes a permitted change to the world, freezes a measurable prospective discriminator, runs matched simulations on separate discovery and holdout seeds, and feeds the outcomes (including failed predictions) into the next question. It does not optimize a fixed outcome.

```sh
node socratic-cli.mjs config.json new-run-directory
```

See `research/socratic/config.example.json` for a concrete adapter configuration. Supply a **trusted** local `.mjs` adapter exporting `createAdapter(config)` with `id`, `factors` (permitted values), `baseline`, `metrics` and `simulate(world, seed)`. Adapters are executable local code and must be reviewed; the model never supplies the executable code. The model endpoint is explicitly configured using the existing INQUIRY environment variables. The model receives the question, available interventions and observed summaries; it does not receive the held-out seeds. Event journal and final receipt preserve proposed changes, observations, negative findings and revised questions. Model outputs cannot authorize external actions.

This is open-ended inquiry within declared simulator capabilities, not unrestricted discovery of new physical laws. Joint interventions need subsequent isolation; a replicated result is evidence within a simulator only. The adapter registry can include structural model alternatives, and different adapters can represent different domains. New mechanisms outside that registry need a new reviewed adapter.

- [Socratic inquiry pilot results](research/socratic/RESULTS.md): executed adaptive questions and preserved failed predictions.

## Structural inquiry: Devil's Advocate and World Architect

`inquiry-structural` extends Socratic inquiry beyond parameter changes. The critic proposes a missing entity or mechanism; the architect expresses a new actor type, membership relation, persistent state and bounded causal rules in a declarative expression language. The engine runs a baseline, inert structural ablation and coupled world on matched seeds, discovers changed observables without a fixed objective, freezes candidates, and challenges them on disjoint seeds. Negative outcomes are retained.

```sh
node structural-cli.mjs config.json new-output-directory
```

See `research/structural/config.example.json`. The included trusted adapter uses the existing private, hash-pinned Samfunn 0 V3; it requires access to that source. Model-generated mechanisms cannot execute arbitrary code. The current interpreter supports sector collectives, member selection, persistent bounded state and three project-related causal hooks; it is extensible but not an unrestricted ontology or simulator generator. Model interpretations remain unverified. New domains require reviewed adapters.

## Adaptive inquiry: decision value and strategic actors

`inquiry-adaptive` combines TIMEWISE-style expected value of sample information with repeated-game learning. It allocates a limited research budget to feasible positive-net-value known probes while reserving an explicit slot for unknown exploration, without assigning fabricated probabilities to unknown mechanisms. A strategic collective can change actions based on realized rewards and acquire previously unavailable, designer-registered actions via low payoff and peer exposure.

```sh
node adaptive-cli.mjs config.json new-output-directory
```

See `research/adaptive/config.example.json`. Probability, utility and cost assumptions are explicit inputs; no empirical calibration or Nash equilibrium claim. The simulator adapter is trusted local code, and all decisions are research-only. The original society source remains private. The game is a bounded representation of strategic learning and unawareness, not unrestricted discovery of new actions.

- [Structural and adaptive inquiry results](research/adaptive/RESULTS.md) — generated actor mechanisms, strategic awareness, and research allocation.

## Continuous inquiry

`inquiry-continuous` feeds holdout observations back into the next research allocation, proposes a revised executable feedback rule, tests the old rule as a matched control and permits actors to compose new actions outside the initial registry. The action generator is bounded to a numerical composition space. The scheduler uses an explicitly heuristic update to the Timewise probability model and protects one of three rounds for open exploration. See `research/continuous/config.example.json`; the source and completed structural receipt must be supplied locally.

```sh
node continuous-cli.mjs config.json new-output-directory
```

The model-generated structural receipt is optional; a validated mechanism can instead be declared directly. Revised mechanisms and replicated metric families are simulator-specific hypotheses, not established improvements or real-world discoveries.

- [Continuous feedback pilot](research/continuous/RESULTS.md) — matched fixed/adaptive allocation, rule controls and action invention.

## Functional inverse of Timewise

`inquiry-inverse` takes replicated observations as input and constructs new, initially unpriced executable intervention alternatives. The regular Timewise assessment can then evaluate the enlarged decision space once utilities are explicitly supplied. Action-set expansion value and information value are separate quantities: a new option can increase immediate expected utility while reducing the value of additional information.

```sh
node inverse-cli.mjs config.json new-output-directory
```

See `research/inverse/config.example.json`. The current inverse constructor generates single-hook ablations from observed metric families using the society adapter's declared hooks. No invented probabilities or utility are assigned to untested alternatives. This is functional inversion, not a mathematical inverse of EVSI. Keep simulator findings and external evidence separate.

- [Functional inverse pilot results](research/inverse/RESULTS.md) — observation-derived alternatives and matched followup menus.

- [Controlled inversion study](research/inverse-controlled/RESULTS.md) — same-family controls and factorial mechanism discrimination.

## Report receipts (Notary adaptation)

`tools/receipts.mjs` adapts the upstream Apache-2.0 Notary receipt contract to this repository's Node toolchain. Every result number in a report must have a receipt in `.notary/turn.json`: a file quote, a logged command output, a calculation over other receipts, a user statement, or an explicit `N/A`. Missing, stale, misattributed or dishonest receipts fail closed.

```sh
node tools/receipts.mjs run -- pytest -q
node tools/receipts.mjs check --message report.md --dir .
node --test tools/receipts.test.mjs
```

The suite covers file/cmd/calc/na receipts, stale files, quotes from the wrong command, missing receipts, dishonest rounding and the exact footer exemption. It is a language adaptation, not a replacement for the upstream Python tool; the upstream remains the reference implementation. Receipts are integrity checks, not independent attestation or proof that a reported event is true.
