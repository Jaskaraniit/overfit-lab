# Contributing to Overfit Lab

Thank you for helping. Overfit Lab's value is its honesty, so the rules below matter more than any feature.

## Principles

1. **No fabricated precision.** Show intervals where they exist, say "not applicable" where a test does not apply, and keep **"I don't know"** an allowed answer.
2. **No fake features.** Every visible chart, number, progress bar and button must be computed from real data. If something cannot be done correctly, document the limitation instead.
3. **Thresholds are named constants with a written rationale.** Never change a threshold to make an example pass. If you change one, re-run the calibration and report the change in error rates.
4. **Never silently change methodology.** Bump `METHODOLOGY` in `engine.js` whenever results can change, explain the change in `CHANGELOG.md`, and compare old and new results.

## Code layout

- Statistics live in pure UMD modules (`stats.js`, `engine.js`, `research.js`, `protocol.js`, `diligence.js`, `verdict.js`). They must run in Node, in a Web Worker and in the page, with no DOM and no dependencies.
- The UI lives in `ui/`. Views register with `OL.view(name, { title, group, render, bind, draw, badge })`.
- Charts must read colours from the theme (`OFCharts.theme`), carry `role="img"` and an `aria-label`, and support hover.

## Every change needs

- **A test.** Every new statistic needs a reference test: a published value, a closed form, or an independent implementation in `tests/crosscheck.py`. Where it feeds a decision, it also needs a calibration row.
- **Green suites:**

  ```bash
  npm test && npm run crosscheck
  python3 -m http.server 8766 & npm run e2e
  ```

- **Documentation** in `docs/` and, for anything user-visible, the README.

## Reporting a statistical problem

Open an issue with a minimal configuration (seed, family, grid, costs), the experiment ID, what you expected and why. References to the literature are very welcome.
