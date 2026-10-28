# Italiano in Pratica

Italian mobile-first application shell. Product requirements are in `SPEC.md`, development rules in `AGENTS.md`, and task progress in `IMPLEMENTATION_PLAN.md`.

## Local development

Use Node.js 22.22.2+ in the 22.x line, 24.15+ in the 24.x line, or 26+, and npm 10 or newer. The testing dependencies require these runtime versions. `.node-version` selects the already installed Node.js 22.23.3 used for validation (`fnm use` if using fnm). Install the locked dependencies with `npm ci`, then run `npm run dev` and open <http://localhost:3000>.

Commands:

- `npm run lint` — ESLint with Next.js/TypeScript rules; warnings fail the check.
- `npm run typecheck` — generate Next.js route types, then check strict TypeScript without emitting JavaScript.
- `npm run build` — production build.
- `npm start` — serve an existing production build locally.
- `npm run test:unit -- shell` — Vitest/React Testing Library shell tests in jsdom; omit `-- shell` to run all unit tests.
- `npm run test:integration -- <suite>` — isolated Node-based Vitest integration suites (see prerequisites below).
- `npm run test:e2e -- shell` — Playwright shell tests against the existing production build; run `npm run build` first. Omit `-- shell` for all E2E tests.

The shell uses Server Components and system fonts; no database, external project, credentials, or font downloads are needed. Reusable Italian copy lives in `lib/strings/it.ts`. Only the error boundaries require client interaction. The home page is a preparation/empty state; catalog, practice, accounts and administration remain future work.

## Test prerequisites and isolation

Install the Playwright Chromium browser once with `npx playwright install chromium` (on Linux, system libraries may require `npx playwright install --with-deps chromium`). Playwright starts and stops its own production server at `http://127.0.0.1:3100`; keep that port free. It refuses to reuse an existing server. The five projects cover 360×800, 390×844, 768×1024, 1280×900, and 390×844 with reduced motion. Tests check Italian metadata/content, landmarks, keyboard navigation, visible focus, 44px control bounds, horizontal overflow and 404 recovery. Home/404 screenshots are attached under ignored `test-results/`; failure traces are retained there too. Use `npm run test:e2e -- shell --project=phone-360` for one viewport.

Vitest uses separate `unit` (jsdom with RTL cleanup) and `integration` (Node, sequential files) projects in `vitest.config.mts`. Neither loads the application's `.env.local`. Integration setup requires `TEST_SUPABASE_URL` to be a loopback HTTP URL and rejects hosted URLs. Future database suites must use separate test credentials and the disposable local schema/fixtures introduced in Task 1.4; do not reuse application or production credentials. No Supabase CLI, database, migrations or database tests are introduced here. Until those suites exist, `npm run test:integration` uses `--passWithNoTests` to report **No test files found** and exit 0 without requiring Supabase; this is not evidence of database coverage. Real test/setup failures still exit nonzero. The setup guard runs when an integration test file exists.

Run local validation in this order: `npm run lint`, `npm run typecheck`, `npm run test:unit -- shell`, `npm run build`, `npm run test:e2e -- shell`. No CI workflow is added because CI execution/provider setup has not been explicitly authorized. These same commands are ready for a later authorized workflow without hosted secrets.

Accessibility checks here cover shell semantics and programmatic live-region assertions, plus browser keyboard/focus, responsive and reduced-motion checks. They do not constitute a full screen-reader or WCAG audit. There are no forms yet; the base stylesheet establishes 1rem input typography for future controls.

`next.config.ts` disables Next.js's automatic agent-rule generation so running the development server does not rewrite the project's `AGENTS.md`.

## Environment boundaries

`.env.example` contains placeholders only. When integration is authorized, copy it to the ignored `.env.local` and supply values locally. The current shell does not read or require Supabase configuration.

Only the Supabase URL and publishable key use `NEXT_PUBLIC_`; Next.js may inline these values into browser JavaScript, so they must be safe to share. Database access will still require RLS when implemented.

`SUPABASE_SERVICE_ROLE_KEY` is privileged and server-only. Never prefix it with `NEXT_PUBLIC_`, put it in `next.config`'s `env` option, return it in a response, or pass it to a Client Component. When server integration is added, keep access in a module guarded by `import "server-only"`; do not install or implement Supabase clients as part of this bootstrap. Never put credentials in the template or commit real environment files.

Compatibility choices: ESLint 9 is the newest major supported by the React/import plugins in Next.js's current ESLint configuration; npm marks this line deprecated, so revisit it when those plugins support ESLint 10. Its transitive visitor-keys dependency requires Node.js 22.13+ or 24+. TypeScript 6 is supported by the current TypeScript ESLint parser; TypeScript 7 is outside its supported range. The npm lockfile fixes the installed dependency tree.
