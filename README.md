# Italiano in Pratica

Minimal application bootstrap. Product requirements are in `SPEC.md`, development rules in `AGENTS.md`, and task progress in `IMPLEMENTATION_PLAN.md`.

## Local development

Use Node.js 22.13 or newer in the 22.x line, or Node.js 24+, and npm 10 or newer. `.node-version` selects the already installed Node.js 22.23.3 used for validation (`fnm use` if using fnm). Install the locked dependencies with `npm ci`, then run `npm run dev` and open <http://localhost:3000>.

Commands:

- `npm run lint` — ESLint with Next.js/TypeScript rules; warnings fail the check.
- `npm run typecheck` — generate Next.js route types, then check strict TypeScript without emitting JavaScript.
- `npm run build` — production build.
- `npm start` — serve an existing production build locally.

The bootstrap uses Server Components and system fonts; no database, external project, credentials, or font downloads are needed. Test infrastructure and the expanded UI shell belong to Task 1.2 and are not included here.

`next.config.ts` disables Next.js's automatic agent-rule generation so running the development server does not rewrite the project's `AGENTS.md`.

## Environment boundaries

`.env.example` contains placeholders only. When integration is authorized, copy it to the ignored `.env.local` and supply values locally. The current shell does not read or require Supabase configuration.

Only the Supabase URL and publishable key use `NEXT_PUBLIC_`; Next.js may inline these values into browser JavaScript, so they must be safe to share. Database access will still require RLS when implemented.

`SUPABASE_SERVICE_ROLE_KEY` is privileged and server-only. Never prefix it with `NEXT_PUBLIC_`, put it in `next.config`'s `env` option, return it in a response, or pass it to a Client Component. When server integration is added, keep access in a module guarded by `import "server-only"`; do not install or implement Supabase clients as part of this bootstrap. Never put credentials in the template or commit real environment files.

Compatibility choices: ESLint 9 is the newest major supported by the React/import plugins in Next.js's current ESLint configuration; npm marks this line deprecated, so revisit it when those plugins support ESLint 10. Its transitive visitor-keys dependency requires Node.js 22.13+ or 24+. TypeScript 6 is supported by the current TypeScript ESLint parser; TypeScript 7 is outside its supported range. The npm lockfile fixes the installed dependency tree.
