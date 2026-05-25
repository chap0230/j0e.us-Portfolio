# Contributing

Thanks for your interest in contributing. This repo is primarily the
maintainer's personal portfolio site, but issues and pull requests are
welcome.

## Local setup

See the [README](./README.md#setup) for prerequisites and install steps.
Short version:

```sh
npm ci
npm ci --prefix infra
```

## Running tests

```sh
npm run lint
npm run type-check
npm test
npm test --prefix infra
```

All four should pass before opening a PR.

## Pull request workflow

1. Branch from `main` (e.g. `git checkout -b fix/typo-in-hero`).
2. Commit your changes with a clear message.
3. Push and open a PR against `main`.
4. CI runs lint, type-check, unit tests, CDK assertions, and a Lighthouse
   pass against the static export. All checks must be green before merge.
5. PRs are squash-merged. `main` deploys automatically on merge.

## Code of Conduct

This project follows the [Contributor Covenant](./CODE_OF_CONDUCT.md).
By participating, you agree to abide by its terms.
