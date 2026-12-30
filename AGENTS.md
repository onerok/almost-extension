# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## What this repository is

The browser extension "Almost: PoE2 Trade Tool" (Chrome and Firefox, Manifest V3, built with WXT). It runs Path of Exile 2 trade searches on behalf of the almost.trade page, and adds badges to items on mobalytics.gg guides and poe.ninja builds.

**It is a published copy.** The upstream source is a private monorepo whose workflow rewrites this repository at every release, so a change merged here is lost at the next one. Comments mention paths that exist only upstream (`scripts/gates/`, `docs/decisions/`, `PLAN.md`, `deploy/`, `.claude/rules/`, `e2e/`); don't go looking for them.

## Commands

Node >= 24 (releases use 24.15.0). Run everything from the repository root.

```sh
npm ci
npm test                          # both workspaces: extension (jsdom), then shared (node)
npm run build -w src/extension    # local build -> reports/extension/chrome-mv3
npm run zip                       # Chrome store zip -> reports/extension/
npm run zip:firefox               # Firefox store zip

# One spec file (path substring); add -t "name" for one test
npx vitest run --config src/extension/vitest.extension.config.ts trade2-call
npx vitest run --config src/shared/vitest.shared.config.ts thrown-text
```

There is no lint or type-check script, and neither ESLint nor TypeScript is installed: passing tests and builds do not mean the types check.

Pushing a `v*` tag runs `.github/workflows/release.yml`, which refuses a tag that differs from the version in `src/extension/package.json`, then tests, zips and publishes an attested release. Zips must be reproducible byte for byte: `wxt.config.ts` strips absolute paths from the bundle and leaves it unminified on purpose, and store zips must be built from the root because module comments depend on the working directory.

## Architecture

Two npm workspaces:

- `src/extension` (`@almost/extension`): the extension.
- `src/shared` (`@almost/shared`): the contract with the almost.trade site, which compiles these same files. No DOM, extension APIs or Node modules here. Changing a message shape affects a site that isn't in this repository.

### Entry points

WXT treats every `*.ts` and `*/index.ts` directly under `src/extension/app/` as an entry point, so **never put a helper, a spec or an `index.ts` there**; use a named folder. Entry points wire the browser APIs into modules that take their dependencies (fetch, scripting, clocks, message sending) as arguments.

### Trade bridge (almost.trade page → trade site)

1. The page posts an envelope to its window. `site.content.ts` → `trade2-relay` checks its source and origin and validates it with the shared `trade2-bridge-reading`.
2. The relay sends the request to `background.ts` → `trade2-call`, which validates it again, builds the URL itself, fetches with the player's session, and returns status, rate-limit headers and body.

This is the security boundary: the page names one of a closed set of request kinds and never supplies a URL; unexpected fields are refused. A new kind needs the shared message types, the shared reading and `callOf` in `trade2-call.ts`, plus the README's request table.

### Badges (mobalytics.gg, poe.ninja)

- `almost-badges` is the site-independent engine: it scans the page, rescans on DOM mutations (once per frame), and adds, updates and removes badges.
- Each site supplies an `ItemReading` (`mobalytics-item-reading`, `poe-ninja-item-reading`) that finds items and builds their addresses, and a `BadgeLook`. poe.ninja also fetches the build's Path of Building code, only when a badge is pressed.
- These content scripts are `registration: "runtime"`: they are not in the manifest. The background registers them from `models/badge-hosts.ts`, whose `js` paths must match WXT's output names.

### Error reports

**This fork sends none:** `reportsAreAllowed` in `background.ts` always refuses, and `error-reports/reports-turned-off/reports-turned-off.spec.ts` guards it. Keep both when merging upstream. The rest of the pipeline is untouched and works as follows.

Content scripts send reports to the background, which alone posts them to almost.trade. Besides errors there are "suspicions": fixed labels for things like a page with no badgeable item. Reports are deduplicated and capped per page load, and must never include the page address, the item or login data.

### Build differences

| | Chrome store (`--mode store`) | Local (default mode) | Firefox |
| --- | --- | --- | --- |
| Badge hosts | optional, granted from `badge-offer.html` | required | required at install |
| `badge-offer.html` (framed by almost.trade) | included | included | left out |
| Error reports (upstream; off in this fork) | sent | sent | only with the user's data-collection permission |

Outside store mode, in either browser, the site script also matches `localhost` and `127.0.0.1:4300`. Manifest permissions live in `wxt.config.ts`; the README documents every permission, request and report as promises to users, so keep it in step with any change to them.

## Conventions

- Imports name the `.ts` file, use `import type` for types, and import WXT helpers explicitly (auto-imports are off). Only erasable TypeScript syntax: `as const` objects instead of enums, no namespaces or parameter properties.
- One folder per module, `name/name.ts`, with `name.spec.ts` beside it (not in a `tests/` folder); types and constants go in `models/`.
- A module's exports come first, private constants and helpers below. Names are descriptive phrases, and literals get named constants, in specs too.
- Unions are dispatched with an exhaustive `switch`.
- Specs mock collaborating modules with the `*.stub.ts` class beside them: `vi.mock(path, () => stub.module)`, then a dynamic `import()` of the module under test. `clearMocks` is off, so mock calls persist between tests unless reset.
- User-facing text lives in `models/extension-copy.ts`.
