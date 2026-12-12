# Italiano in Pratica — Product and Technical Specification

**Status:** Proposed baseline for implementation  
**Official product name:** Italiano in Pratica  
**Italian tagline:** *Esercitati, impara, migliora.*  
**Suggested repository name:** `italiano-in-pratica`  
**Specification version:** 1.0.1 (branding update)  
**Date:** 2026-10-28  
**Primary stack:** Next.js (App Router), React, TypeScript, Supabase (PostgreSQL + Auth), Vercel  
**Primary audience:** People practicing Italian grammar, especially B1/B2 learners  
**Authoritative language for this document:** English  
**Mandatory application interface language:** **Italian (it-IT), everywhere**

> **Purpose:** Build a small, reliable, mobile-first Italian grammar practice application. Users must be able to start practicing quickly, without registration. The administrator creates exercise content with ChatGPT, imports it as structured JSON, reviews and corrects it in the application, and publishes multiple independently accessible versions of a test. Optional accounts allow learners to save and synchronize their progress, subject to administrator approval.

## Terminology and post-M3 refinement (2026-10-30)

**Categoria** identifies a broad coherent grammatical subject; **Gruppo** is an independently selectable exercise collection; **Domanda** is one question/answer; **Revisione** is an immutable published snapshot; **Tentativo** is one learner attempt. Internal `edition` names and existing URLs remain for compatibility. English “edition” below means Gruppo, never a revision. Existing authored titles and historical snapshots are preserved. Optional selection policy is revision-pinned; missing settings retain legacy behavior without rewriting old JSON. The deferred teacher/student groups feature is unrelated to exercise groups.

## 1. Product principles and boundaries

1. **Study first.** Every core feature must directly support practicing Italian or administering the exercises.
2. **Mobile first.** Design and implement learner screens for narrow smartphones before wider screens. Desktop must also work well.
3. **All visible UI is Italian.** See Section 3. This applies to *all* user roles and states. The displayed app name is **Italiano in Pratica**.
4. **No login wall.** Browsing the catalog, answering exercises, and seeing corrections must work without an account.
5. **Simple, maintainable design.** One Next.js app, one Supabase project, no independent API server, no microservices or unnecessary state libraries.
6. **Content separate from code.** A new quiz or question set is imported as JSON and published from the administration UI, without source-code edits or redeployment.
7. **Keep all published editions accessible.** Creating a new edition must never silently replace an earlier published edition.
8. **Correct mistakes safely.** An administrator can fix imported or published questions; historical submissions must retain the exact revision used for grading.
9. **Limited costs and personal data.** Avoid per-question remote AI calls, collect minimal learner data, and build basic abuse protections.
10. **No speculative features.** Advanced analytics, gamification, recommendations, PWA/offline sync, payments, social/community features and in-app AI generation are explicitly outside the MVP.

## 1.1 Functional requirements (MVP)

| ID | Requirement |
|---|---|
| FR-01 | Public catalog with quiz and edition selection; no required registration. |
| FR-02 | Mobile-first multiple-choice and typed-answer exercises. |
| FR-03 | Metadata-based filters and randomized question/option order. |
| FR-04 | Server-side grading and explanations only after final submission. |
| FR-05 | Retry, scores and clear Italian feedback. |
| FR-06 | Multiple independently published editions of each quiz. |
| FR-07 | Admin JSON import, validation, preview and publication. |
| FR-08 | Admin visual correction of imported/published questions using draft revisions and publication history. |
| FR-09 | Optional accounts, email verification and manual admin approval. |
| FR-10 | Approved learner's private saved attempt history and cross-device access. |
| FR-11 | Administrative approval/rejection/suspension of registered users. |
| FR-12 | Secure isolation of answer keys, learner data and admin operations. |
| FR-13 | Italian-only interface and accessibility support on phone and desktop. |

These are functional IDs for traceability; the acceptance criteria in Section 11 specify how to verify them. Features outside the initial delivery are listed in Section 13.

## 2. Roles and permissions

### 2.1 Visitor (`guest`)

- Can view and filter published quizzes and editions, complete an exercise, view the final grade and explanations, and retry.
- Can study selected current-published conjugations without an account through the limited read-only exception in §5.4.
- Does not have to provide an email, log in, or request approval.
- May have in-progress session state in the browser, but cross-device progress is not promised. The MVP need not retain anonymous history after the session.
- Cannot access administration functions or private learner histories.

### 2.2 Registered learner (`student`)

- Signs up with email verification and must be **manually approved** by an administrator before account-only functionality becomes available.
- While pending or rejected, can continue to practice using the same public guest flow.
- When approved, can store completed attempts, view personal history and basic progress, and use the same account on multiple devices.
- Can access only their own private profile and attempt records.

### 2.3 Administrator (`admin`)

- Can import JSON, create quizzes and editions, edit questions and answer keys, preview, publish/unpublish/archive, inspect revision history, and approve/reject/suspend accounts.
- Can view operational administrative information and import records; access to learner data must be limited to what is genuinely needed.
- Administrator status is provisioned securely out of band; **never** grant `admin` through a client-controlled signup field or editable profile form.

### 2.4 Approval statuses

`pending`, `approved`, `rejected`, `suspended`.

- New verified accounts start as `pending`.
- Only admins can change approval status; record the actor and timestamp of changes.
- A suspended user loses account-only privileges but may use public practice unless separately rate-limited for abuse.
- Admin accounts cannot be suspended or demoted using ordinary student-facing operations.

## 3. Language policy — mandatory

**Every application interface string shown to visitors, students or administrators must be in Italian (`it-IT`).** Use the official app name **Italiano in Pratica** consistently in page headings, navigation, metadata, emails and admin views, and use the tagline *Esercitati, impara, migliora.* where appropriate. This includes:

- Navigation, page titles, buttons, forms, placeholders, filters, tooltips and empty states.
- Signup, login, email-verification and account-approval states.
- Validation messages, errors, confirmations, notifications and loading messages.
- Admin import/editor/revision/publishing screens.
- Grades, result summaries, answer explanations, accessibility labels and metadata visible to users.
- Email templates sent by the application (where configurable), legal notices and user-facing help.

The development repository, source comments and technical documents may be in English. JSON property names and internal identifiers may be in English. Quiz prompts, alternatives and explanations **must be written in Italian**. Do not hard-code English UI text or expose raw provider/technical error messages to users. Prefer a small central Italian strings module; full internationalization tooling is unnecessary until additional UI languages are explicitly requested.

Sample Italian labels (illustrative): `Tutti i test`, `Scegli un test`, `Gruppo 1`, `Inizia`, `Conferma le risposte`, `Riprova`, `Risposte corrette`, `La tua risposta`, `Spiegazione`, `Accedi`, `Registrati`, `In attesa di approvazione`, `Importa JSON`, `Modifica domanda`, `Salva bozza`, `Pubblica`, `Richieste di registrazione`.

## 4. Core user journeys

### UJ-01: Practice as visitor

1. Open the public catalog without signing in.
2. Choose a category, then an independently selectable group directly; no public quiz-family or level selection step.
3. Set quiz-specific filters when provided (e.g. verb and tense).
4. Answer the selected questions on a phone or desktop.
5. On the final question, explicitly choose **Correggi il test**; then view the score, correct answers, mistakes and concise explanations. Complete responses submit directly. Missing responses require the small confirmation described in Section 5.3, without an intermediate review page.
6. Click `Riprova` to start a new attempt with an appropriately reshuffled order.

### UJ-02: Save progress as student

1. Request an account and verify email.
2. See an Italian-language pending-approval message until approval.
3. Continue guest practice if desired.
4. After approval, sign in, complete tests, and view saved results and simple performance by quiz.

### UJ-03: Import and publish

1. As an admin, choose whether to create a group or add questions to a selected group. Opening import from a group preselects it.
2. Select a JSON v1 file. The application validates it, prepares or reuses the working draft, saves the questions and checks completeness automatically. The same page shows the persisted result and is ready for another file. Optional paste, preview and editing remain available.
3. Review any coverage gaps and fix them in the draft. Publish explicitly when ready. The published group appears in the catalog without a new deployment.

### UJ-04: Publish several editions

- Internal quizzes remain technical content families; learners select groups directly within a category.
- An **edition** (`Gruppo 1`, `Gruppo 2`, etc.) is a separately selectable published question set under that family.
- Example: edition 1 has 30 questions; edition 2 has 40 new questions; an optional edition 3 may combine content from the first two.
- Adding an edition does not hide or overwrite other published editions.
- Admin can create an edition by importing a new JSON set, or by copying an existing edition and adding/removing questions.
- Edition numbering is unique within each quiz; the public UI always shows the edition chosen.

### UJ-05: Fix a question after import or publication

- Admin opens an edition, locates a question, and edits its prompt, choices, acceptable answers, explanation, metadata or filters in a simple visual form.
- Edits to a published edition produce a **draft revision**. The live edition remains on its currently published revision until admin explicitly publishes the corrected revision.
- Published revisions are immutable and retain a basic audit trail; the current published revision determines what a new student sees.
- Existing attempts retain their original revision and original grade. The MVP **does not automatically recalculate historic grades**; a future manual regrading feature may be added separately.
- Provide a basic history list and at least the ability to inspect previous revisions. A one-click rollback is desirable but can be deferred if implementing it adds undue complexity.

## 5. Quiz behavior

### 5.1 Initial question types

- **`multiple-choice`**: single correct option; options have stable IDs; render as large, accessible touch targets.
- **`text-input`**: user types an answer; one or more accepted answers; text normalization policy is explicit and tested.

Additional types such as matching, sentence ordering and multi-blank exercises are **out of MVP**. Keep the data contract extendable but do not implement them yet.

**Question readability (S-UI-01):** The existing plain-text `prompt` may end with a secondary note introduced by the exact newline marker `\nNota: `. Display the main text prominently and the note underneath in smaller, subdued but accessible text, before answer controls. The final exact marker separates the note only when both parts contain non-whitespace text; preserve both parts verbatim, including internal newlines, Italian punctuation, accents and apostrophes. Ordinary newlines (including CI/NE sentence → transformation exercises), inline `Nota:`, legacy `Indizio:` and malformed/empty markers remain authored text. This is a presentation convention, with no new schema field/version, grading rule or content rewrite. Student questions and protected admin previews share this presentation; completed/historical corrections retain the original full prompt. Existing specialized pronoun/conjugation presentation is preserved. The generated single-choice instruction is visually hidden while the native radio fieldset/legend and prompt description remain accessible. Never remove educational instructions or interpret prompt/note text as HTML or executable Markdown.


### 5.2 Filters, selection and randomization

- Quiz JSON defines available question-level metadata (e.g. `category`, `verb`, `tense`, `person`) and selectable filters.
- The engine filters first and applies the group-level `edition.settings.questionSelection` policy from the exact published revision. `all-questions` makes every eligible distinct question available, including questions sharing a pronoun variant, with no equal-per-variant count or imported-pool pedagogical cap. Optional runtime attempt size is applied separately as specified in Section 5.2.1; All and legacy omitted-size calls include the full eligible pool. Omitted policy preserves legacy `one-per-slot` sampling. Conjugations require `one-per-slot`: personal tenses retain six-person sampling; supported impersonal forms select one question. Every new attempt shuffles the selected questions; shuffle choices separately when enabled.
- A rerun must create a fresh attempt and **attempt** a different permutation when more than one order is possible; if practical, ensure it differs from the immediately preceding order. Randomness cannot guarantee unique sequences forever.
- Selection must not accidentally show questions belonging to unselected categories or verb tenses.
- If a filter produces zero questions, show an Italian empty-state message and block starting the attempt.
- All six persons for conjugation are: `io`, `tu`, `lui/lei`, `noi`, `voi`, `loro`. The UI can label `lui/lei` as one grammatical-person slot, not two separate questions.
- **Personal conjugation acceptance criterion:** for each advertised verb–tense combination, publication requires at least one question for each of the six grammatical persons. Multiple questions per person are allowed. When one verb and one tense are selected, a standard attempt presents **exactly six questions**, one randomly sampled per person, regardless of pool size. Do not start an incomplete six-person attempt without an explicit clear warning.
- **Impersonal conjugation extension (S-5.3-01):** exact labels `gerundio` and `participio passato` resolve to `impersonal-single-form`; all other tense labels retain `personal-six-person`. Impersonal questions require verb/tense and omit person; a supplied person is invalid. Each observed or advertised verb/form combination requires exactly one question: zero or duplicates warn in drafts and block publication. Mixed selections sum six questions per personal pair and one per impersonal pair. Gerundio means simple gerund; participio passato means the masculine singular dictionary form. No agreement or compound-gerund exercise is added. JSON v1, stable IDs and revision-pinned historical grading are preserved.
- For the original four direct/indirect pronoun subjects, `one-per-slot` presents eight questions per selected complete subject (32 across four); `all-questions` with runtime All (or omitted size) presents all eligible questions, e.g. 8, 24, 40, 80 or another imported count. Publication retains minimum coverage of `io`, `tu`, `lui`, `lei`, `noi`, `voi`, `loro (maschile)`, `loro (femminile)` for those four subjects, without equal-count requirements. Reflexive stressed/unstressed subjects, `ne`, and reflexives + `ne` use explicit `all-questions`, with no artificial eight-slot requirement. Reflexive variant metadata is optional; invariant `ne` forbids it. The original four types share the public category **Pronomi personali — forme semplici**. Existing technical pronouns ownership is retained; future reflexive/ne public placement remains undecided. See QUIZ_SCHEMA for stable IDs. Existing six/32 datasets remain supported. Support the intended 50 verbs when imported.

### 5.2.1 Configurable independent-question attempts (S-QUIZ-02)

Before starting an independent-question group, offer **Numero di domande**: `12` (**12 domande — Test breve**), `24` (**24 domande — Test normale**), `48` (**48 domande — Test lungo**), or `all` (**Tutte le domande — Test completo**). Default to 24, including small pools. Show the actual published eligible count after confirmed filters/subtopics, the resulting attempt count and the selected option. All subtopics initially remain selected; an explicit empty selection blocks starting, never falling back to all. Mixed groups expose **Senza sottoargomento** explicitly.

Determine capability from metadata and the revision-pinned selection policy: no conjugation combinations and no legacy pronoun slots. Generic grammar groups (including congiuntivo exercises represented as independent grammar) work with either existing policy; pronouns require explicit `all-questions`. Legacy fixed-slot pronouns retain eight-per-subject coverage; conjugations retain their separate complete six-person/impersonal proportional algorithm and existing size control. No category-title matching or new import setting is introduced.

The server filters the current published revision first, then uniformly samples without replacement from the eligible union. Numeric size is `min(requested, eligible)`; All includes the full eligible pool. Never duplicate questions, require grammatical-person coverage for independent questions or select deterministic first-N rows. Preserve question/option shuffle settings; when question shuffling is disabled, retain source order within the randomly selected subset. Warn before starting more than 100 questions, without changing or disabling All. Published eligibility counts require every page, including pools over 1,000 questions.

Sign the validated size together with filters, selected IDs/order and revision. Retry preserves size and confirmed filters and follows the established current-published-revision retry policy; it creates a fresh attempt without answers/results, may repeat questions and does not promise disjoint samples. Original grading/history remain pinned to the signed original revision. If changed availability no longer matches the displayed expected count, reject rather than silently substitute a count. Omitted size retains legacy full-selection semantics for old requests/envelopes.

Only `12 | 24 | 48 | "all"` are allowed; reject other numbers/types, forged filters/IDs and tampered contexts. Keep HMAC/session/expiry checks, authentication before signed-context decompression and its 2 MiB bound. Start/retry requests remain capped at 64 KiB; completed submissions retain their existing 2 MiB cap, 5,000-answer maximum and 10,000-code-unit per-answer limit. The ordinary ID-bearing submission, scorer and persistence contract stay unchanged. Refuse a start whose signed retry request cannot fit within 64 KiB or whose raw signed context exceeds the existing 2 MiB decompression cap, even if compression makes its request small, rather than silently shortening All. If unusually long submitted answers exceed their existing cap, retain them and show useful Italian feedback. Existing two-hour attempt expiry remains in force.

### 5.3 Correction and scores

**S-CONJ-STUDY-01 exception:** The separate public **Studia le coniugazioni** section described in §5.4 intentionally reveals selected published conjugation forms. Quiz correction, scoring and protected-answer delivery remain unchanged.

- **Direct completion (S-UI-02):** Keep **Precedente** and **Successiva** on nonfinal questions; the final primary action is **Correggi il test**. Remove **Vai al riepilogo** and the mandatory **Controlla prima di inviare** state. Reaching or answering the final question never submits automatically. Typed Enter advances nonfinal questions and focuses the final correction action; activating that action explicitly submits. Sequential navigation permits skipping and later changing answers without loss.
- Fully answered attempts submit immediately, with no confirmation. When any response is missing (unselected choice or empty/whitespace-only text under existing normalization), show an accessible native modal with the missing count, **Continua il test** and **Correggi comunque**. Continue preserves every response and focuses the first missing question; Escape restores the correction trigger. Confirm sends all signed question IDs and unchanged raw string responses (empty string for an untouched question). The existing scorer counts blanks incorrect and excludes them from attempted count; total/percentage denominator remains the entire signed selection. Nonblank choice answers must still match signed option IDs.
- Disable answers, navigation, abandonment and submission while a request is in flight; synchronously lock duplicate actions. Display Italian loading/error feedback. Failure retains the original envelope/responses for deterministic and saved-history-idempotent retry, with expiry and rate limits intact. Corrections appear only after server-confirmed success. Fresh **Riprova** retains signed group/filters/subtopics/size under the existing current-revision policy and clears answers/results. Historical result links and admin previews are separate and unchanged; the old review state has no route or persisted URL requiring redirection. No sampling, grading, educational content, table-shape or historical regrading change is part of this task; the sole database routine change is described below.
- **Incomplete-attempt persistence (S-UI-02 follow-up):** eligible approved learners save complete, partial and entirely unanswered submitted attempts. Store every selected question in original order with its exact raw response; normalized blanks represent unanswered items and must be incorrect. Nonblank choices remain real option IDs and genuine option ordering is retained. Blankness follows existing JavaScript normalization (ECMAScript trim whitespace, including NBSP/FEFF); no placeholder answer or question omission is permitted. History derives attempted/unanswered counts from stored raw responses and shows **Non risposta**, original revision-pinned corrections and explanations without regrading. The function-only forward migration and companion reader must be validated together; history-compatible code must be ready before activation. After separate owner authorization, the function-only migration is installed in everyday LOCAL Supabase with the compatible history reader present. Other environments require their own authorization and migration review; no hosted installation or deployment is implied.
- Primary behavior: show corrections **after submitting the completed test**, not after each answer.
- Show number correct, number attempted, percentage, correct response, learner response and explanation for each item.
- Each item is scored as correct/incorrect in the MVP; percentage = correct answers / total questions × 100. Do not create a complex weighting system.
- Text answers: trim surrounding whitespace, collapse repeated interior whitespace, and compare case-insensitively under Italian locale. **Do not silently ignore accents or apostrophes**; these may be grammatically meaningful. Multiple explicitly accepted gender/number variants are allowed.
- For grammatical forms with gender agreement, JSON must enumerate appropriate acceptable variants (e.g. `sono andato`, `sono andata`) when both are valid in the exercise.
- Avoid revealing private answer keys in initial page HTML, React Server Component payloads, public database queries or client-side bundles. Grade on the server at submission time; only then return item-level correct answers and explanations.
- This is a learning tool, not a secure examination product. Rate-limit anonymous grading to discourage automated answer harvesting; anti-cheat infrastructure is not required.

### 5.4 Studia le coniugazioni (S-CONJ-STUDY-01)

Public study uses only the current published revision of the existing **Coniugazioni — Risposta scritta** group. Existing question metadata and accepted answers are authoritative; no second conjugation database, imported audit inventory, generated missing forms, new tables or saved responses. Search the available published verbs (81 in the owner audit), select one or multiple available tenses, then type one answer per grammatical slot. Order personal forms io/tu/lui-lei/noi/voi/loro; gerundio and participio passato have one slot; imperative has tu/Lei/noi/voi in separate affirmative/negative blocks. Each block is corrected independently with **Verifica e mostra le risposte**, using the quiz's existing normalization against every stored accepted alternative. Editing uses compact rows with person/form label and input on the same line. Enter moves focus to the next editable study input in visual order across blocks; at the end it focuses verification without activating it. Reveal removes the inputs and shows person and expected forms inline: normalized blanks are neutral black without grading labels/icons; correct nonempty answers show expected forms in green; incorrect nonempty answers show expected forms in black followed by the learner's form in red parentheses. Correct/incorrect labels remain screen-reader-only for nonempty answers. All-empty blocks simply reveal all forms neutrally. Never show scores, percentages, unanswered counts or error summaries. Editing offers one verification action; reveal offers only **Riprova**, which clears that block and restores focus to its first remounted input. Study never starts/submits attempts or writes histories, and requires no account.

Display reliably recognized paired essere compound forms with compact gender notation, e.g. **sono andato/a**, **siamo andati/e**. This is display-only: retain every original accepted answer for validation and do not make the abbreviation a required or newly accepted input. Never collapse different auxiliaries, stems, meanings or ambiguous constructions; preserve all other explicitly required alternatives inline without invented sense, auxiliary or register classifications. Published answers remain unchanged. For the eight audited applaudire present/subjunctive slots, prefer stored contemporary forms and label stored -isc- alternatives as rare; do not generate a missing preferred answer. Explain that tables reflect the published exercises and may omit context-dependent alternatives. Document remaining linguistic review needs.

A narrow server-side read-only contract accepts only a selected verb and bounded selected tenses, resolves the approved group's current publication itself, and returns only grammatical slots and accepted conjugation forms for that selection. Catalog responses contain only verbs/available tenses. Never accept arbitrary group, revision or question IDs, and never return prompts, explanations, unrelated keys, full question banks, drafts, superseded content, administrative information, identities or histories. Recheck current publication after reading. Existing trusted selected-item read facilities may be reused server-side without changing their privileges; discard their extra fields before public serialization. No grading, signed-attempt, authorization or answer-protection mechanism is relaxed.

## 6. JSON import contract (version 1)

This section defines the **minimum supported import shape**. A dedicated `QUIZ_SCHEMA.md` or versioned Zod schema may further specify details; it must not contradict this document.

```json
{
  "schemaVersion": 1,
  "quiz": {
    "slug": "passato-prossimo",
    "title": "Passato prossimo",
    "description": "Esercizi sul passato prossimo.",
    "level": "B1"
  },
  "edition": {
    "number": 1,
    "title": "Gruppo 1",
    "settings": {
      "shuffleQuestions": true,
      "shuffleOptions": true,
      "correctionMode": "after-submit"
    }
  },
  "filters": [
    {
      "key": "verb",
      "label": "Verbo",
      "values": ["andare"]
    },
    {
      "key": "tense",
      "label": "Tempo verbale",
      "values": ["passato prossimo"]
    }
  ],
  "questions": [
    {
      "id": "andare-pp-io",
      "type": "text-input",
      "prompt": "Coniuga 'andare' al passato prossimo: io",
      "metadata": {
        "verb": "andare",
        "tense": "passato prossimo",
        "person": "io"
      },
      "acceptedAnswers": ["sono andato", "sono andata"],
      "explanation": "'Andare' usa l'ausiliare 'essere'."
    }
  ]
}
```

**Note:** This small sample has only one question to show the format; it is **not** a complete six-person conjugation dataset and must not pass the complete-set validation for a real six-person test.

For multiple-choice items, use `options: [{"id":"a","text":"mi"}, ...]` plus `correctOptionId`. Each option ID must be unique within the question.

### Import requirements

- Validate with Zod on the **server** before persisting. Client-side validation may add immediate feedback but cannot replace server validation.
- Check supported `schemaVersion`, duplicate quiz/edition identifiers, uniqueness of question IDs, allowed question types, required fields, valid option references and answer keys, and valid filter values.
- Validate coverage for declared complete question pools: at least one question per grammatical person for each advertised personal verb–tense combination, exactly one person-free question for each advertised supported impersonal verb/form combination, and at least one question per required pronoun variant in each advertised original direct/indirect pronoun subject. Missing coverage produces draft warnings and blocks publication. Additional questions for an already covered person or variant are valid when their question IDs are unique. Do not impose these special completeness requirements on unrelated grammar categories. Keep JSON version 1 with the optional compatible `edition.settings.questionSelection` setting; attempt selection is a separate engine responsibility (Section 5.2). New pronoun subjects use the coverage rules in Section 5.2.
- Never silently overwrite an existing published edition. Require a clearly selected action: **create new edition** or **create draft revision of an existing edition**.
- Provide an Italian error report with paths such as `questions[12].acceptedAnswers`, suitable for fixing problems without changing the code.
- Limit upload size and number of questions per import with configurable documented limits. Sanitize/render content as plain text; do not evaluate imported JavaScript or unsafe HTML.
- Drafts may be saved before publication; publishing requires a final validation pass.
- Keep an import origin/audit entry and a copy or fingerprint of the submitted payload for troubleshooting, without duplicating every historical learner response.

## 7. Database design — deliberately minimal

Use Supabase PostgreSQL with SQL migrations kept in the repository. Prefer few tables with clear responsibility over a complicated content management system.

| Table | Core purpose |
|---|---|
| `profiles` | Auth user ID, display name, role, approval status, timestamps |
| `quizzes` | Quiz family: slug, Italian title/description, level, catalog metadata |
| `quiz_editions` | Edition number, quiz ID, visibility/archive status, active published revision ID |
| `edition_revisions` | Immutable published snapshots (and working drafts), revision number, metadata, editor, timestamp |
| `revision_questions` | Ordered question data per revision; **public question fields only** |
| `revision_answer_keys` | Private accepted answers, correct option ID and post-submission explanations; separate from public queryable content |
| `attempts` | Approved user ID, edition/revision IDs, submitted timestamp, item count, score |
| `attempt_answers` | Per-question responses and result, attached to an attempt |
| `account_approval_events` | Admin action, applicant ID, status transition and timestamp |

Simplifications:

- It is acceptable to store validated question payloads as `jsonb` rather than normalizing every option and filter into separate tables.
- A **revision** is a snapshot of an edition's contents; do not build a general-purpose Git-like revision system in the database.
- Duplicating question text across a few edition snapshots is acceptable initially. Complex cross-edition question deduplication is **not** required for the MVP.
- The latest published revision is the only one used for **new** attempts; historical attempts continue pointing to their original revision.
- Imported content, registered profiles and attempts persist in PostgreSQL; temporary guest inputs need not be saved there.
- Explanations that contain or disclose correct answers belong in private answer-key storage until a completed attempt has been graded.

### 7.1 Auth and access policy

- Supabase Auth manages sign-up, email verification and sessions.
- `profiles` maps 1:1 to `auth.users`; approve only verified accounts.
- Public RLS access is restricted to published quiz/edition/revision **public fields**; never make answer-key tables publicly readable.
- Student RLS access: only own approved-profile data and own attempts/answers.
- Admin operations use server-side authorization checks and restrictive RLS or privileged server access where justified. Never expose service-role keys to the browser.
- Carefully design public content views/RPCs so `draft` revisions are not discoverable by guests or students.
- Grade answers through a trusted server function using the revision identified by the submitted attempt. Do not trust client-submitted scores, correct flags or account IDs.
- Test RLS and negative authorization cases before launch.

## 8. Registration, approval and abuse protection

1. Public practice requires no login.
2. Signup requires email verification; initial status is `pending`.
3. The admin UI lists pending applications and supports `Approva`, `Rifiuta`, `Sospendi` and (where appropriate) `Riattiva`.
4. Pending/rejected/suspended accounts have no access to authenticated history features; they may still access public practice.
5. Implement basic per-IP/session rate limits for signup, anonymous grading and sensitive endpoints. Apply CAPTCHA or bot challenges to signup where practical, **not to every quiz question**.
6. Do not promise that manual approval alone prevents anonymous endpoint abuse.
7. Keep collection of personal information minimal. Do not expose student email addresses in public responses.
8. Provide basic Italian privacy information, account deletion/erasure workflow and retention rules consistent with applicable EU data-protection obligations. Avoid marketing email and tracking by default.
9. User-facing feedback must be in Italian, including after rejection or suspension.

## 9. Mobile-first UI and accessibility

### 9.1 Navigation and page requirements

**Student-facing pages:** public home/catalog, quiz/edition overview, interactive attempt, final results, Studia le coniugazioni (§5.4), login/signup/verification/pending approval, and personal history for approved accounts.

**Admin pages:** simple dashboard, quiz and edition list, import/preview, question editor and revision history, and registration approval queue.

- Primary student journey should take only a few taps: `Catalogo` → `Categoria` → `Gruppo` → `Filtri` → `Inizia`.
- Avoid complex dashboards or multiple navigation levels before a learner can answer a question.
- On narrow screens, show one question at a time (or a compact, readable progression), a visible progress indicator, and a large primary action.
- Input fields must work well with mobile keyboards; support Enter appropriately without accidentally submitting an incomplete test.
- Prevent accidental loss of an in-progress attempt on navigation where reasonable.
- Prefer simple responsive vertical layouts; no side-scrolling tables, tiny radio buttons or hover-only controls.
- Design admin edit/import screens to be usable on mobile as well, though desktop may be more efficient for long editing sessions.

### 9.2 Concrete responsive acceptance criteria

- Test key flows at **360px, 390px, 768px and desktop widths**.
- No unintended horizontal page scrolling or clipped controls at these viewport widths.
- Primary touch controls should meet roughly **44 × 44 CSS px** touch target guidance where feasible.
- Body text and inputs must remain legible; use approximately 16px default form input text to avoid mobile zoom issues.
- Labels associated with inputs; visible keyboard focus; semantic headings and form controls; screen-reader announcements for validation and final results.
- Support reduced-motion preferences and good contrast, aiming at **WCAG 2.2 AA**.
- All aria labels and visible assistive text are in Italian.

## 10. Technology and code structure

- **Framework:** Next.js App Router + React + TypeScript.
- **Deployment:** Vercel. Use environments for local development and production; deployment is never automatic to production without user approval during development.
- **Backend:** Supabase Auth and PostgreSQL; no separately deployed Node/Express API.
- **Styling:** Tailwind CSS; a small set of accessible components (shadcn/ui where useful), not a large design system.
- **State:** local React state/hooks; add a state-management library only after a specific need emerges.
- **Validation:** Zod schemas shared where safe, authoritative server-side validation for all writes.
- **Backend interaction:** Server Components for catalog/detail pages; Client Components for quiz interactions; Server Actions or Route Handlers for submissions and admin changes.
- **Testing:** Vitest + React Testing Library (logic/components), Playwright (complete flows), plus authorization/RLS integration tests.
- **Code organization:** a single repository with focused `app/`, `components/`, `features/quiz/`, `features/admin/`, `lib/supabase/` and `lib/validation/` directories. Prefer the simplest idiomatic structure; exact folder layout is for Codex to propose.
- **Dependency policy:** choose stable supported versions at implementation time; no premature version pinning in this specification.

### 10.1 Important server/client boundary

The question display model returned to the browser contains question ID, prompt, relevant metadata and choices, **never** the correct answer or explanation revealing it. On completion, the server fetches the protected key, grades against the **exact immutable revision**, and returns result details. The UI renders all result text in Italian.

**Limited public study exception (S-CONJ-STUDY-01):** §5.4 authorizes accepted conjugation forms only for the selected verb/tense(s) from the current published revision of Coniugazioni — Risposta scritta. This separate, read-only study contract does not change quiz preparation/submission payloads or expose any unrelated keys, full question banks, private/admin data, drafts or superseded revisions.

## 11. Quality and acceptance criteria

Each criterion must have at least one specified verification method in the implementation plan.

| ID | Acceptance criterion |
|---|---|
| AC-01 | A guest can browse and complete a published quiz without signup. |
| AC-02 | A quiz with 30 questions and another edition with 40 questions can both remain published and separately playable. |
| AC-03 | Admin can import validated ChatGPT JSON, preview, edit and publish, without editing source code or redeploying. |
| AC-04 | Admin can fix a published question by publishing a new revision; new attempts use the new revision and old attempts retain the original revision. |
| AC-05 | With one verb and one personal tense selected, a standard conjugation attempt contains exactly six questions, one randomly sampled per person from a pool covering all six persons; multiple questions per person are allowed in the dataset. |
| AC-06 | Pronoun types can be selected individually, in arbitrary combinations, or all together. Original four subjects retain eight-variant minimum coverage and legacy eight/32 sampling. An explicit all-questions group makes every eligible question available, with variable per-variant counts; runtime All includes each once, while optional numeric attempts follow Section 5.2.1; reflexive/ne subjects use all-questions without artificial eight-slot requirements. |
| AC-07 | Retry starts a fresh shuffled attempt; when possible its order differs from the previous attempt. |
| AC-08 | Quiz correct answers and explanations appear only once the completed test is submitted; separate public conjugation study follows §5.4. |
| AC-09 | Quiz correct-answer data is absent from public HTML, client payloads, public APIs and client bundles before submission. The sole public study exception is the narrow current-published conjugation selection in §5.4/§10.1; unrelated keys and quiz payload protections remain unchanged. |
| AC-10 | Server independently calculates grades; manipulating a client score does not alter the stored result. |
| AC-11 | A new account requires email verification and manual admin approval before saved-progress features are enabled. |
| AC-12 | A pending, rejected or suspended user may still take public quizzes but cannot read or write protected learner history. |
| AC-13 | Approved learners can sign in on a different device and see their previously saved results. |
| AC-14 | RLS/authorization tests show a student cannot access another student's results or admin operations. |
| AC-15 | The catalog, quiz, results, registration and admin workflows remain usable at 360px and 390px without horizontal scrolling. |
| AC-16 | **Every visible interface string is in Italian**, including admin screens, accessibility labels and user-facing errors. |
| AC-17 | Invalid imports show actionable Italian-language errors and cannot be published silently. |
| AC-18 | No new deployment is needed to publish a new quiz edition or a correction. |

## 12. Scope and implementation sequence

**M1 — Foundation:** project bootstrap, Italian UI shell, Supabase migrations, role/auth security groundwork, basic CI/tests.

**M2 — Public practice:** catalog, edition selection, two question types, filters, randomization, secure after-submit grading, results and retry; responsive mobile UI.

**M3 — Admin content:** JSON import, preview, drafts, multi-edition publishing, question editing and simple immutable revisions.

**M4 — Optional accounts:** email verification, admin approval queue, approved learner history and synchronization across devices.

**M5 — Release hardening:** authorization/RLS and mobile E2E coverage, accessible UX, rate limits, privacy essentials, error handling, production deployment on approval.

Codex should break each milestone into small, individually verifiable tasks and map all `FR`/`AC` items to implementation work. Avoid implementing out-of-scope features merely because a library makes them easy.

## 13. Decisions intentionally deferred

- Automatic regrading of historic attempts after an answer key correction.
- A reusable global question bank with cross-edition deduplication.
- Advanced analytics, leaderboards, streaks, spaced repetition and adaptive exercises.
- In-app ChatGPT/OpenAI API calls to generate content.
- Offline PWA install/synchronization.
- Payments, subscriptions, organizations and teacher/student groups.
- Automatic signup approval at scale (the data model should allow a later policy change).
- Multi-language application interface (Italian only in the first release).

## 14. Handoff requirements for Codex

After this `SPEC.md` is reviewed:

1. Generate `AGENTS.md` containing repository conventions, quality gates, Italian UI policy, security boundaries, scope discipline, and instructions to **not push, deploy, or incur paid API usage without explicit approval**.
2. Generate `IMPLEMENTATION_PLAN.md` with numbered, atomic tasks, dependencies, acceptance criteria, verification commands and completion states. Reference this specification's acceptance criteria.
3. Create a formal `QUIZ_SCHEMA.md` and versioned Zod schemas during the appropriate planned task, based on Section 6. Do not add a second incompatible JSON format.
4. Do not implement features or initialize external services until the task plan has been reviewed and approved.
5. Record material assumptions and unresolved design choices instead of silently changing product requirements.

---

**Definition of success:** A learner can open the application on a phone, choose a published Italian grammar test, practice immediately, and see reliable corrections. The administrator can create, correct and publish more content through a simple Italian-language interface. Approved accounts can save progress; the architecture remains small and affordable.


## PM3-03 — Simplified category/group hierarchy and multi-select filters

The public hierarchy is **Categoria → Gruppo → Filtri → Quiz → Risultati**. Categories show a short instruction and direct clickable group cards, without an intermediate Argomento/family heading, B1/B2 level or revision/version label. Each available group remains distinct even when family-local numbers overlap. The approved category **Pronomi personali — forme semplici** contains direct/indirect stressed/unstressed types as question filters, never four top-level categories. No Pronomi combinati category or additional content is introduced.

A group's optional public display name is mutable group metadata, separate from immutable revision titles. Administrators may name it through authorized stale-checked management; publication/correction/copy/history still identify the stable group. Existing JSON titles and historical snapshots are preserved. Without an assigned name, use the authored title (omitting a trailing question-count annotation) or family title plus group number for generic Versione/Gruppo titles. Duplicate card names gain family/group context, with the stable slug as a final collision discriminator. Counts appear once per card; preparation shows the actual selected attempt count.

Pronoun filters use Italian checkboxes, all available types checked by default, with Seleziona tutti and Deseleziona tutti. Empty selections disable start and show Italian guidance. Multiple values within one dimension combine with OR; active dimensions combine with AND. Filtering precedes the exact revision's selection policy and shuffling. Trusted start rejects unknown keys, forged/unavailable values and invalid/empty/incomplete selections against that published revision's metadata; signed envelopes bind the selected filters, IDs and order. Neither question pools nor protected answers are sent for preparation. Existing conjugation verb/tense controls and six-person sampling, import/publication coverage, grading, retry and RLS remain intact.

## PM3-04 — Permanent Group Deletion

A verified, approved administrator may explicitly and permanently delete one independently selectable group, including a published group. This is an intentional exception to snapshot/history retention: all of that group's draft/published revisions, public question snapshots, protected keys/explanations, correction lineage, saved attempts/results/answers and owned lifecycle metadata are removed atomically. Withdrawal and archive continue hiding new public access while retaining content/history. Deletion never removes categories, families, users or unrelated attempts/revisions, and never renumbers surviving groups. Independently copied groups survive; only a copy's now-unresolvable source-revision link is cleared, with this consequence disclosed before confirmation.

Group management provides a separate destructive Italian action, a live authorized impact summary and an explicit typed confirmation phrase (`ELIMINA`). The summary distinguishes current-revision questions from all historical question records and includes the stable group identity, category, revision count, saved-history counts and publication state. Only aggregate history counts are exposed, never private learner identities/responses or protected answers. The server/database independently authorize deletion; a dependency-state fingerprint and transactional locking reject stale or competing confirmations. All intended deletion succeeds or rolls back. Deleted groups disappear from fresh public/admin queries and direct public URLs. Previously issued attempts for deleted content fail safely in Italian; other groups' attempts retain their original behavior. This feature adds no bulk deletion or account/history workflow.

## PM3-08 — Incremental JSON Import for Existing Groups

Verified, approved administrators can explicitly append new JSON v1 questions to an existing group through **Aggiungi domande da JSON**. File selection starts validation and additive draft saving. The same page shows the saved count and publication readiness separately. An optional preview remains available. The sole editable draft is retained. On the legacy backend, when none exists, the current visible published snapshot seeds a correction draft in the same append transaction. The scalable backend instead uses the resumable hidden reference fork defined in S-QS-06 below. Ambiguous multiple drafts and archived/unavailable targets fail safely. No independent group or automatic publication is created.

Append preserves every existing question ID, prompt, answer, explanation and stored order, the target title/settings/selection policy, primary category, active pointer and immutable history. Incoming duplicate IDs or IDs already in the target block the entire operation; distinct IDs with coincident text are retained with a review warning. Compatible filter values are unioned without removing existing values. Structural errors block saving; merged coverage gaps warn in drafts and remain mandatory publication errors, including advertised conjugation verb × tense gaps. Explicit publication and original-revision grading are unchanged. See QUIZ_SCHEMA for field compatibility and README for the administrator workflow.

Within PM3-08, conjugation management also offers **Esporta copertura del gruppo**: a private structural JSON manifest, explicitly distinct from importable quiz JSON v1. It identifies the group and exact source revision, prefers the sole editable draft, reports metadata-derived verbs/tenses, observed and advertised combinations, six-person slot counts and missing coverage, and contains no prompts, answers, learner data or operational audit. Ambiguous sources fail rather than being combined. The incremental preview reuses the same authoritative coverage calculation to display per-combination/per-person counts before and after append, existing/new/empty combinations, grammatical completeness and separate final publication eligibility. This adds no new paradigms, publication rule, content mutation or analytics system.

S-5.3-01 extends the PM3-08 coverage report and preview to impersonal forms: each combination resolves its paradigm; personal counts remain unchanged and impersonal completeness requires exactly one question without person. Mixed reports identify both paradigms. This is the narrowly authorized exception to the original personal-only scope above.


## S-SUBTOPIC-01 — Optional subdivisions within generic grammar groups

Generic grammar retains one common `metadata.category` and immutable primary category per group. Optional `metadata.subtopic` identifies a subdivision, not a second category. JSON version 1 remains valid without this field; historical data is not reinterpreted or rewritten. Subtopic IDs use 1–120 lowercase ASCII letters/numbers with single hyphens between words. Optional validated Italian labels belong to the existing subtopic filter declaration, not question metadata.

A verified, approved administrator may explicitly convert a legacy generic multi-category document: select the destination category, inspect source names/counts, confirm their shared subject, preview the normalized content, then save a draft separately. No automatic merging, publication or relaxation of homogeneous-category validation occurs. Identifier collisions, incompatible metadata, reserved categories and mismatched existing destinations fail. Conversion preserves every question/answer/option/explanation and the original names as labels; the original payload fingerprint remains provenance.

Generic preparation offers searchable, bounded, accessible multiple selection of actual published subtopics, all selected initially. Mixed pools include an explicit **Senza sottoargomento** choice; entirely unsubdivided groups retain their prior interface. Empty selections cannot start. Server filtering uses the union of selected pools before selection/shuffling, rejects unavailable values and signs the chosen filters/revision/IDs. Retry retains the signed selection and uses the current published revision; original grading/history remain pinned. Subtopic request filters are rejected for specialized conjugation/pronoun engines. Conjugations and fixed-slot pronouns retain their existing sampling rules; independent-question attempt sizes are specified in Section 5.2.1 (S-QUIZ-02).


## S-CONJ-CAP-01 — Uniform revision capacity, unchanged attempt limits

Legacy complete revision reconstruction, editing, additive merge and publication allow **6,000 stored questions uniformly across all categories**. This is a legacy full-document workflow limit, not a scalable collection ceiling; S-QS-06 below governs immutable-version collections. Incoming full and incremental uploads remain limited to **5,000 questions**. JSON v1, strict metadata/coverage validation, immutable published snapshots, authorization and explicit publication remain unchanged. This amendment supersedes earlier 5,000-total revision wording only.

All byte limits remain unchanged: raw upload/editor bodies and compact reconstructed documents **2 MiB**, start/retry **64 KiB**, raw signed context/authenticated decompression **2 MiB**, submissions **2 MiB**, at most **5,000 answers** and **10,000 code units per answer**. Document accounting uses UTF-8 `JSON.stringify` bytes; PostgreSQL `jsonb::text` inserts whitespace and is not the same serialization. Selected attempts above 5,000 return Italian HTTP **413 before signing**, without truncating All. Filters and numeric sizes retain their existing semantics.

The forward migration `20261113000000_revision_capacity.sql` replaces only append/save-draft count checks. Owner-authorized everyday LOCAL activation changes the installed ledger **25 → 26**; no hosted installation is authorized. Existing questions, keys, revisions, histories, profiles, approvals, Auth, limiter state, RLS and privileges are preserved. Installation and educational import/publication are distinct actions.

The 5,176-question prospective model is **2,026,873 bytes**, only **70,279 bytes (3.35%)** below 2 MiB, before finalized filter/metadata/content changes. This is not an import-readiness guarantee: remeasure and validate the exact finalized merged document before legacy import/publication. Future 5,152 selected slots exceed the unchanged attempt cap. Imperative engine/metadata, linguistic conversion and actual content import remain separate work. Near-capacity full draft replacement can take about 45s locally within the unchanged 60s deadline; hosted latency/concurrency and physical-device accessibility remain unverified.

## S-QS-06 — Bounded incremental collections (owner-approved, dormant)

Immutable-version collections have **no fixed total question-count or serialized-document ceiling**. The legacy 6,000-question/2 MiB reconstructed-document limit remains on legacy full-document workflows only. Growing a collection does not require resubmitting existing questions or copying unchanged prompts, options, keys, explanations or metadata. Stable logical question IDs remain within the existing group; an exact same-group/same-ID content version can be reused after exact comparison, including every accepted alternative and optional field. Corrections create new immutable versions and replace draft memberships only. Published revisions and saved histories remain unchanged.

JSON v1 file/paste batches remain at most **5,000 incoming questions and 2 MiB raw UTF-8**. HTTP request bodies, including administrative envelopes, remain at most 2 MiB, so a near-limit file may require splitting to leave envelope space. SQL independently bounds the batch. Item edits permit at most 100 replacements/removals and 2 MiB per operation. Protected content pages stop at 100 items/512 KiB, with the existing historical one-item exception up to 2 MiB; small metadata/coverage/history pages stop at 100 records/128 KiB. Download large collections in bounded v1 draft-import parts plus structural manifests, never a giant reconstructed browser document. Retain all unrelated attempt, request, abuse and response safeguards; collection capacity does not increase attempt capacity.

A first correction uses a hidden resumable fork, copying at most 1,000 lightweight membership/declaration records per transaction. Content copy into an independently selected different group creates destination-owned versions in bounded pages; ordinary incremental addition stays in the same logical group, including the existing conjugation group. Checkpoints commit with each page, retries return committed progress, and changing the source invalidates the fork. Partial forks cannot be edited, imported into or published. A completed fork is tracked separately from registry/publication readiness. Confirmation after fork preparation requires a new generation-bound preview.

Each append/edit is atomic and binds live approved verified admin identity, group, selected draft, expected generation and active pointer, exact request fingerprint and operation UUID. Duplicate IDs within a batch or already in the draft reject append; changed content under an existing ID requires explicit edit. Matching committed receipt replay returns the original result without a new write, even after later generations; changing bytes, actor or intent conflicts. Failed transactions leave no partial version/key/membership/receipt. Separate committed batches remain when work is interrupted. Lists, preview, searching, editing, coverage and history are paged, with Italian progress/conflict/resume feedback.

Import completion proves transfer integrity only. Draft warnings and coverage pages are not a publication certificate. Every edit invalidates derived evidence. Complete generation/rule-bound collection validation, authoritative summaries and atomic publication remain S-QS-07 prerequisites. S-QS-06 prepares private implementations for disposable synthetic testing only: normal application mutation wrappers remain closed, raw storage remains default-deny, registry readiness and public pointer/publication guards remain closed, and no backend is activated. Environment-specific activation requires later explicit owner authorization. No real conjugation import, educational rewrite or automatic publication is authorized by this amendment.
