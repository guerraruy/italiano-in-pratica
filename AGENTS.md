# Development instructions

## Source of truth and scope

- Read `SPEC.md` before working; do not modify it unless explicitly instructed. Before any implementation task, also read `AGENTS.md` and `IMPLEMENTATION_PLAN.md` in full.
- Document authority: `SPEC.md` defines product requirements; `AGENTS.md` defines development and execution rules; `IMPLEMENTATION_PLAN.md` defines task definitions, dependencies, acceptance criteria, progress, and implementation order.
- If these documents conflict, report the conflict before proceeding with affected work; never silently choose a different product behavior.
- Use the specification for detailed behavior, roles, JSON contract, milestones, and FR/AC acceptance criteria. Do not duplicate or silently change its requirements.
- Work on one approved task at a time. Make only changes required by that task, verify them, report results, and stop; do not start the next task automatically.
- Perform documentation, planning, and implementation work only when explicitly authorized by the current task.
- When planning is authorized, use small, independently verifiable tasks, map all FR/AC items to work, and specify a verification method for every acceptance criterion. Implementation and external-service initialization require a reviewed, approved task plan.
- Inspect repository structure, applicable instructions, and Git status before changes. Do not assume application code, tooling, or a Git repository exists; preserve unrelated work.
- Record material assumptions and unresolved choices. For unspecified technical decisions, choose the simplest maintainable solution and document meaningful tradeoffs.

## Implementation task workflow

- Before execution, identify the authorized task ID in `IMPLEMENTATION_PLAN.md`, verify its dependencies are complete, and review its FR/AC references, acceptance criteria, and required validation. Execute only the explicitly authorized task.
- After the work, run the required validation checks. Update the task in `IMPLEMENTATION_PLAN.md` to `Complete` only when all mandatory criteria pass; record concise completion evidence, actual validation outcomes, and relevant limitations. Failed or unexecuted mandatory checks do not qualify as complete.
- If blocked, mark the task `Blocked` in `IMPLEMENTATION_PLAN.md` and describe the reason. Report results or blockers and stop; do not start another task automatically.

## Product and interface

- Prioritize practicing and learning Italian, simplicity, and usability. Keep the path from catalog and edition selection to practice short.
- Use the name **Italiano in Pratica** consistently and the tagline *Esercitati, impara, migliora.* where appropriate.
- All user-facing content must be Italian (`it-IT`): navigation, forms, validation, errors, authentication, configurable emails, administration, quiz content, explanations, metadata, and accessibility labels. Translate provider errors into useful Italian messages; never expose raw technical errors.
- English is allowed for source code, internal identifiers, comments, technical documentation, and commit messages. Prefer a small central Italian strings module over unnecessary internationalization tooling.
- Design mobile-first. Every student-facing feature must work on narrow phones; admin workflows must also remain usable on mobile. Use readable vertical layouts, visible progress, accessible touch controls, and reasonable protection against accidental attempt loss.
- Keep deferred features out of the MVP: additional question types, automatic historical regrading, global question deduplication, advanced analytics/gamification, in-app AI generation, offline sync, payments, teacher/student groups, and multilingual UI.

## Architecture and code quality

- Use one Next.js App Router application with React, strict TypeScript, Supabase Auth/PostgreSQL, and Vercel. Use Tailwind CSS and a small set of accessible components; use shadcn/ui only where useful.
- Keep UI rendering, quiz selection/scoring, persistence, and authorization clearly separated. Keep imported content separate from rendering code.
- Prefer Server Components; use Client Components where interaction requires them. Use Server Actions or Route Handlers for submissions and admin mutations.
- Use focused modules in an idiomatic single-repository structure, following established conventions once present. Do not introduce a monorepo, microservices, or an additional backend without a demonstrated need and an explicit scope decision.
- Prefer readable, maintainable code, focused components/functions, and local React state/hooks. Avoid clever abstractions, premature optimization, unnecessary dependencies, and state-management libraries without a concrete need.
- Choose stable supported dependency versions at implementation time. Keep SQL migrations in the repository when database work is authorized; prefer the specification's minimal data model over a general-purpose CMS.

## Quiz engine and content lifecycle

- Implement only single-answer `multiple-choice` and `text-input` formats initially, using stable question/option IDs and the version 1 JSON contract in specification Section 6.
- Treat imported JSON as untrusted. Validate with Zod on the server before persistence and again before publication; client validation is supplementary. Check identifiers, schema version, types, required fields, answer references, filter values, and declared dataset completeness.
- Set and document configurable upload/question-count limits. Render imported content as plain text; never evaluate scripts or unsafe HTML. Give actionable Italian errors with precise field paths and retain import provenance plus a payload copy or fingerprint.
- Support import/paste, preview using shared quiz rendering, visual editing, drafts, explicit publication, and independently selectable groups (internal editions) without code edits or redeployment. Never silently overwrite a published edition; require a selected new-edition or draft-revision action.
- Published revisions are immutable. Corrections create drafts and go live only through explicit publication; preserve audit/history inspection. New attempts use the current published revision; existing attempts retain their exact original revision and grade. Do not automatically regrade history.
- The quiz engine must filter eligible questions first, apply the revision-pinned explicit group selection policy (all eligible questions or legacy one-per-slot sampling), then shuffle the selected questions on each new attempt and options separately when enabled. Retry creates a fresh attempt and attempts a different order when possible. Block zero-question selections with Italian feedback.
- Imported pools may contain multiple questions per grammatical person or pronoun variant when question IDs are unique. Published complete pools require at least one question for every required slot in each advertised group; missing coverage produces draft warnings and blocks publication. A standard one-verb/one-tense conjugation attempt selects exactly six questions, one per person: `io`, `tu`, `lui/lei`, `noi`, `voi`, `loro`.
- Keep pronoun variants distinct from conjugation persons. Missing `questionSelection` preserves legacy one-per-slot selection: eight questions per original complete pronoun subject, 32 across four. Explicit `all-questions` includes every eligible distinct question, without a fixed count per variant. Reflexive/ne subjects require all-questions and no artificial eight-slot coverage; ne is invariant. Original four subjects retain minimum eight-variant coverage. Conjugations keep their six-person rule. See SPEC/QUIZ_SCHEMA for the authoritative policy and subject IDs.
- Reveal corrections only after completed-test submission. Keep scoring deterministic and independently testable: correct/incorrect per item, percentage = correct / total × 100; show attempted count, learner/correct answers, and explanations.
- Normalize text by trimming, collapsing internal whitespace, and comparing case-insensitively under Italian locale. Preserve meaningful accents/apostrophes; valid gender/number alternatives must be explicitly enumerated in accepted answers.

## Authentication, authorization, and data safety

- Public browsing, practice, results, and retry require no account. Accounts are optional; verified email and manual admin approval are required for private saved history and cross-device access.
- Enforce `pending`, `approved`, `rejected`, and `suspended` states on the server. Pending/rejected/suspended users retain public practice but cannot use protected history. Only admins change approval status; audit actor/timestamp and protect admin accounts from ordinary student operations.
- Provision admin roles securely out of band, never through client-controlled signup/profile fields.
- Enforce authorization on the server and through appropriate restrictive Supabase RLS policies. Never rely solely on client checks. Approved learners access only their own protected profile/attempt data; restrict admin access to necessary operations/data.
- Public queries expose only published public quiz fields; drafts, private learner data, answer keys, and explanations revealing answers must remain protected.
- Never include protected answers in initial HTML, RSC payloads, public APIs/queries, or client bundles. Grade on a trusted server against the attempt's exact revision and validated question selection; never trust client scores, correctness flags, or account IDs. Return correction details only at the authorized correction stage; admin previews require admin authorization.
- Never expose secrets or privileged Supabase credentials to the browser. Keep answer keys separate from publicly queryable question data.
- Apply basic per-IP/session limits to signup, anonymous grading, and sensitive endpoints; consider signup bot challenges where practical. Do not add per-question CAPTCHA or elaborate anti-cheat infrastructure.
- Minimize personal data, keep emails out of public responses, and implement Italian privacy information, account erasure, and retention rules consistent with the specification. Avoid marketing/tracking by default.

## Testing and validation

- When implementing features, add appropriate Vitest/React Testing Library unit/component tests, authorization/RLS integration tests, and Playwright end-to-end tests. Prioritize filtering, completeness, randomization/retry, normalization, scoring, revision preservation, import validation, authentication, and authorization.
- Test negative permission cases, cross-user isolation, manipulated client grading data, and answer-key absence from pre-submission browser responses/payloads. Verify guest flows and account-status restrictions.
- Test key flows at 360px, 390px, 768px, and desktop widths, including admin workflows. Check no horizontal overflow/clipped controls, roughly 44 × 44 CSS px primary touch targets, and approximately 16px form input text.
- Verify Italian-only UI, associated labels, semantic controls/headings, visible keyboard focus, screen-reader validation/results announcements, reduced motion, and contrast aiming at WCAG 2.2 AA.
- Run checks relevant to the approved change using tooling actually present. Never claim unexecuted tests passed; report exact validation commands, outcomes, and checks blocked or omitted with reasons.

## Execution and reporting

- Do not commit, push, deploy, create infrastructure resources, or incur paid API usage without explicit authorization. Do not interpret a specification milestone as authorization for those actions.
- At task completion, report changed files, validation results, material assumptions, and unresolved issues. Stop at the approved scope and wait for further instructions.
