# Offline CP-SAT single-page packing benchmark

This directory contains an optional, offline optimality benchmark for single-page,
fixed-orientation rectangle packing. It does not change the runtime packer and does
not add any solver dependency to the packages.

## Input

Input is anonymous rectangle geometry only:

```json
{
  "cases": [
    {
      "id": "synthetic-blocks",
      "metric": "blocks",
      "rectangles": [{ "width": 3, "height": 3 }],
      "options": {
        "maxWidth": 8,
        "maxHeight": 8,
        "padding": 0,
        "border": 0,
        "extrude": 0,
        "blockWidth": 2,
        "blockHeight": 2
      }
    }
  ]
}
```

Each placement rectangle is `width + 2 * extrude + padding` by
`height + 2 * extrude + padding`. The bin limits are
`maxWidth - 2 * border + padding` and `maxHeight - 2 * border + padding`. Output
dimensions are the tight bounding box of the placed rectangles, with no padding
forced onto block multiples. The objective is
`ceil(width / blockWidth) * ceil(height / blockHeight)`; `1 × 1` blocks therefore
score pixels.

`benchmarks/cpsat/fixtures/small.json` contains only synthetic small cases. Its
optima are also computed by the exhaustive grid solver in `bruteforce.mjs`.

## Setup and run

Pin the optional solver in an isolated environment outside the repository (or in
the gitignored `.cache/`):

```bash
python3 -m venv .cache/cpsat-venv
.cache/cpsat-venv/bin/pip install -r benchmarks/cpsat/requirements.txt
pnpm build
SPRITECRATE_CPSAT_PYTHON=.cache/cpsat-venv/bin/python \
  node benchmarks/cpsat/run.mjs \
  --input benchmarks/cpsat/fixtures/small.json \
  --output /tmp/spritecrate-cpsat-small.json \
  --time-limit 3 --seed 0
```

`ortools==9.15.6755` is pinned in `requirements.txt`. The runner uses one solver
worker and a fixed seed. It runs the current built SpriteCrate `best` and `deep`
layouts, passes a valid `deep` layout as the CP-SAT hint and incumbent, adds the
necessary area lower bound, and verifies every solver layout independently for
coordinates, spacing, limits and objective value.

Statuses are:

- `optimal`: CP-SAT proved the objective and the layout verified.
- `feasible`: a valid solution exists but the time limit expired before proof.
- `timeout`: the solver did not find a solution in time; a valid hint/incumbent
  and a reliable lower bound are still reported when available.
- `unknown`: no valid solution or bound was produced.
- `infeasible`: the model proved there is no single-page layout.

For each case the report contains the objective upper/lower bounds, area lower
bound, net savings against `deep`/`best`, largest empty rectangle in the chosen
layout, timings and verification results.

## Tests

The unit tests cover the independent verifier, lower bounds, maximal empty
rectangle and exhaustive small-sample optima. The optional CP-SAT integration
test runs when `SPRITECRATE_CPSAT_PYTHON` points to a Python with OR-Tools, or
when `.cache/cpsat-venv/bin/python` exists:

```bash
SPRITECRATE_CPSAT_PYTHON=.cache/cpsat-venv/bin/python \
  pnpm exec vitest run tests/cpsat-benchmark.test.ts
```

Do not commit game assets, game identifiers, local paths or measured game details
to this directory. Keep real measurements in a local temporary directory.
