# Baseline results

- Baseline branch: `main`
- Baseline commit: `c632fbe545ab1d40bd2a9f87dfc47fb6b460ba3c`
- Recorded on: 2026-12-07
- Purpose: A0 baseline before the hardening changes.

## Commands required

| Command | Result |
|---|---|
| `npm run test:unit` | NOT RUN — execution environment could not clone the repository |
| `npm run build:all` | NOT RUN — execution environment could not clone the repository |

## Execution limitation

A local clone was attempted from the repository, but DNS resolution for `github.com` failed (`Could not resolve host: github.com`). The repository did not expose an available GitHub Actions workflow to run these checks remotely.

These results are deliberately marked **NOT RUN**, not passed. No claim is made about the baseline test or build status. Re-run both commands against the baseline commit in a network-enabled checkout to complete A0.
