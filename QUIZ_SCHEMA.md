# Italiano in Pratica — Quiz JSON, version 1

Use this contract when asking ChatGPT to generate exercises. Return **one JSON object**, without Markdown fences or comments. Write prompts, choices, explanations, titles and filter labels in Italian. Examples and test fixtures are synthetic; they are not the official educational content or the intended official 50-verb list.

The contract implements [SPEC.md Section 6](SPEC.md#6-json-import-contract-version-1). Import fields remain flat within each question; there is no separate import format for public/private data.

## Structure and fields

Unknown properties are rejected at every object level. No coercion, default answers or automatic content correction occurs. All required strings must contain non-whitespace text. Optional strings, when supplied, must also be nonblank. Text is preserved verbatim, including meaningful accents/apostrophes. IDs are stable: retain them when editing a question or reordering options.

| Field | Rule |
|---|---|
| `schemaVersion` | Required number, exactly `1`. |
| `quiz` | Required object: `slug`, `title`; optional `description`, `level` (e.g. `B1`). |
| `quiz.slug` | Lowercase ASCII letters/numbers separated by single hyphens, e.g. `passato-prossimo`. |
| `edition` | Required object: positive integer `number`, Italian `title`, `settings`. |
| `edition.settings` | Required booleans `shuffleQuestions`, `shuffleOptions`; `correctionMode` must be `"after-submit"`. Optional `questionSelection`: `"one-per-slot"` or `"all-questions"`; omission retains legacy sampling and is preserved verbatim. |
| `filters` | Required array, possibly empty. Each entry has `key`, Italian `label`, and nonempty unique string `values`. Keys cannot repeat. |
| `questions` | Required nonempty array, subject to configured question limit. |
| Question common fields | Required `id`, `type`, `prompt`; `metadata` identifying the primary category; optional `explanation`. IDs unique throughout this payload. |
| Question/option IDs | ASCII letters/numbers, hyphens and underscores; first character must be a letter or number. Case-sensitive. |

`level` is a catalog label, not an additional question filter. This task checks payload identifiers; checking whether `(quiz.slug, edition.number)` already exists requires persistence and the later explicit new-edition/draft-revision action. A validator success never authorizes overwriting a published edition.

### Question types and answers

- `multiple-choice`: `options` contains at least two `{ "id": "a", "text": "lo" }` objects; option IDs are unique **within that question**. Required `correctOptionId` references exactly one option. This is single-answer selection; multiple correct options are unsupported.
- `text-input`: required `acceptedAnswers` is a nonempty array of nonblank strings. Enumerate every valid alternative, such as `["sono andato", "sono andata"]`. Do not use expressions, regexes, or placeholders as answer rules.
- `explanation` is optional for either type and always protected until corrections are authorized. Fields belonging to the other type are rejected.

Validation does not grade or normalize answers. Later grading must trim, collapse interior whitespace and compare case-insensitively under Italian locale while preserving accents/apostrophes, as specified. Schema validation cannot establish linguistic correctness or verify that natural language is Italian; admin review is still necessary.

### Shuffle decision

Keep the existing boolean `shuffleQuestions`. `false` is accepted **only as a draft with a warning**; publication requires `true`, with an Italian error explaining the setting. This preserves the import shape while respecting SPEC Section 5.2: every new attempt, including retry, shuffles questions and attempts a different order when possible. `shuffleOptions` may be `true` or `false`. Attempt selection and retry use the published revision settings.

## Primary category and group identity

Each persisted quiz family has one immutable `primary_category`, inherited by every edition and revision. It is derived from the existing question metadata, so JSON v1 needs no separate primary-category field: complete conjugation metadata maps to `conjugation`, the eight supported pronoun subjects map to `pronouns`, and another explicit category maps to `grammar:<category>`. All questions in an import must identify the same primary category, including drafts. Mixed families and unclassified questions are rejected with Italian field paths. Missing personal six-slot, impersonal one-form or pronoun eight-slot coverage remains a draft warning within the chosen category.

Changing a category requires a separate quiz family, not a revision or moving an edition. Multiple quiz families may share a primary category (for example different levels); the public category page lists their groups directly without an intermediate family level, keeping identities and links distinct. Existing quiz slug/edition-number URLs remain valid. Do not infer category from titles or counts. A database guard independently enforces category membership and immutable parent relationships; final publication still requires the full server validator.

## Metadata and filters

Only these question `metadata` keys and filter `key` values are supported:

| Key | Meaning / values |
|---|---|
| `category` | Nonblank category identifier. The eight pronoun subject IDs below are reserved; other grammar categories may use a consistent string such as `articoli`. |
| `verb` | Nonblank infinitive label, e.g. `andare`; no fixed verb list or arbitrary tense list. |
| `tense` | Nonblank tense label, e.g. `passato prossimo`. |
| `person` | Conjugation only: `io`, `tu`, `lui/lei`, `noi`, `voi`, `loro`. |
| `pronounVariant` | Pronouns only: IDs in the table below. |

If any of `verb`, `tense`, `person` is present, `verb` and `tense` are required. Personal tenses also require `person`. Exact supported impersonal labels `gerundio` and `participio passato` must omit `person`; supplying any person is a structural error. Unknown tense labels remain personal. The original four direct/indirect subjects require one of the original eight `pronounVariant` IDs. Reflexive subjects accept optional variant metadata, including the additional `loro` (unspecified gender) ID, without mandatory slots. `ne` forbids variant metadata because it is invariant. A variant requires a supported pronoun subject. Pronoun metadata cannot be combined with conjugation metadata on the same question. Metadata/filter strings must have no leading or trailing whitespace; comparisons are exact and case-sensitive.

Each question must identify its primary category through complete conjugation/pronoun metadata or an explicit other `category`. A declared filter requires the corresponding metadata on **every** question, and every question's value must appear in that filter's `values`. Metadata does not require a filter. Unknown filter keys, invalid person/variant values, duplicate keys/values and out-of-list question values are structural errors. A declared value with no questions produces a draft warning and prevents publication.

### Pronoun identifiers and Italian labels

Use identifiers in JSON and labels from `lib/quiz/metadata.ts` for the interface:

| `category` | Italian label |
|---|---|
| `direct-unstressed` | Pronomi diretti atoni |
| `direct-stressed` | Pronomi diretti tonici |
| `indirect-unstressed` | Pronomi indiretti atoni |
| `indirect-stressed` | Pronomi indiretti tonici |
| `reflexive-unstressed` | Pronomi riflessivi atoni |
| `reflexive-stressed` | Pronomi riflessivi tonici |
| `ne` | Particella ne |
| `reflexive-ne` | Riflessivi + ne |

| `pronounVariant` | Italian label |
|---|---|
| `io` | io |
| `tu` | tu |
| `lui` | lui |
| `lei` | lei |
| `noi` | noi |
| `voi` | voi |
| `loro-masculine` | loro (maschile) |
| `loro-feminine` | loro (femminile) |
| `loro` | loro |

`loro` is optional for reflexive subjects only. `lui/lei` is one conjugation person; `lui` and `lei` are separate pronoun variants. Do not put pronoun variants in `person`. Filter labels such as `Categoria`, `Verbo`, `Tempo verbale`, `Persona` and `Variante` are Italian; the later UI maps reserved values to the labels above.

## Completeness, drafts and publication

There is no extra `complete` flag or second format. **Advertising filter values declares complete selectable sets.**

1. When both `verb` and `tense` filters exist, every advertised verb × personal-tense combination must contain **at least one question for each of the six conjugation persons**; each supported impersonal combination must contain **exactly one person-free question**. This includes wholly absent combinations. An edition advertising two verbs and two personal tenses therefore needs coverage of all six persons in all four combinations. Split editions or adjust advertised filters if the supplied coverage is not rectangular.
2. Every verb/tense combination actually present in metadata is also checked, even without filters. Omitting filters cannot disguise an incomplete conjugation set.
3. Each original direct/indirect pronoun category present in metadata or advertised by the category filter must contain **at least one question per required variant** (eight variants). A single complete category can also be published independently.
4. Multiple questions for the same person/variant are valid when question IDs are unique. Counts need not be equal across slots. A 40-question category with five questions per variant is complete; 40 questions missing one variant are incomplete. Existing six-question conjugation and 32-question pronoun datasets remain valid minimum pools.
5. Reflexive subjects and `ne` require explicit `all-questions` and have no fixed coverage/count requirement. Advertised filter values still require matching questions. Arbitrary other grammar categories have no special six/eight-item rule.

Call `validateQuizJson(json, { mode: "draft" })` when saving a draft. Structural errors (including missing keys/answers, invalid metadata and duplicate IDs) fail in both modes. Completeness violations and `shuffleQuestions: false` return `success: true` with `warnings`; this means **valid draft**, not publishable content. The SPEC's one-question conjugation example yields five missing-person warnings.

Immediately before publication, call the same validator with `{ mode: "publish" }`. All completeness/settings warnings become blocking errors. Never publish based on an earlier draft result. The caller must enforce server authorization and explicit publication; those workflows are outside Task 1.3.

### Group-level selection policy (post-M3)

`edition` remains the JSON/internal name for a **Gruppo**, independently selectable from the catalog. A **Revisione** freezes its settings, questions and keys; a **Tentativo** pins that revision and the exact selected stable IDs. This is a compatible JSON v1 extension, not a new schema version.

- `"questionSelection": "all-questions"`: filter first and make **every** eligible distinct question available. Runtime All (or omitted attempt size) includes each exactly once and shuffles; optional numeric independent attempts sample this pool as specified in S-QUIZ-02. Sharing `pronounVariant` does not deduplicate distinct IDs. With runtime All, a single original pronoun subject with 1/3/5/10 questions per variant yields 8/24/40/80 questions; any positive imported count per slot is allowed, including unequal counts. There is no pedagogical maximum. Technical limits below still apply.
- `"questionSelection": "one-per-slot"` or **omitted**: preserve legacy behavior. Sample one per original pronoun variant per selected subject (eight each, 32 across four), or one per personal conjugation person per verb/tense (six); supported impersonal verb/forms select exactly one question. General grammar makes all eligible questions available before optional runtime size sampling. Omission is never materialized as a default during import, reconstruction, correction, copying or publication; historical snapshots stay byte-for-byte stored as before.
- Conjugations require omitted/`one-per-slot` policy; `all-questions` is rejected for conjugation imports to preserve paradigm-based sampling. New reflexive/ne subjects require explicit `all-questions`; they do not inherit legacy eight-slot coverage. Invariant `ne` must omit `pronounVariant`.
- Every new attempt and `Riprova` shuffles; retry makes a fresh signed attempt and avoids the immediately preceding order when possible. Options shuffle independently when enabled. A policy is read only from the trusted active revision, never from a learner request. Publication changes the active policy only for new attempts; old attempts grade their exact original IDs/keys/revision.

The draft editor exposes **Selezione delle domande**. A policy change to published material requires a correction draft and explicit publication. Copies preserve source policy; existing groups are never silently converted. Original direct/indirect completeness still means at least one per variant, **never exactly one or equal counts**. Filter-specific all-question selections may narrow to matching variants; missing/zero selections cannot start. No curriculum content is supplied by this change.

### PM3-07 practice selections and supported paradigms

Public preparation allows multiple actual verbs and tenses. OR within each dimension and AND between dimensions select their Cartesian product. Every requested pair must be complete; empty, forged, absent or partial combinations cannot start. For each complete pair the trusted selector samples six personal slots or takes its single impersonal question before shuffling all selected questions. Counts come from complete metadata partitions and the same server selector, not a hardcoded multiplier or question-pool size. Signed attempts retain exact revision, filters and IDs; retry samples and shuffles anew.

PM3-07 originally supported personal conjugations only. Supplemental S-5.3-01 adds the two supported impersonal forms described below; other labels retain legacy personal interpretation. No schema-version bump or required paradigm field is introduced.

## Limits, errors and untrusted content

`lib/validation/import-schema.ts` is guarded by `server-only`. The authoritative entry point accepts raw JSON text and parses it using `JSON.parse`, then Zod. Defaults:

- `maxBytes`: **2,097,152 bytes (2 MiB)** of UTF-8, checked before parsing.
- `maxQuestions`: **5,000**, checked by Zod before semantic completeness checks.

Attempt transport has separate existing limits: start/retry request bodies are capped at 64 KiB (including the previous signed envelope), and grading submissions at 2 MiB. Very large pools/IDs/answers may reach those byte limits before the 5,000-question import limit. These are explicit transport errors, never silent eight-question truncation. This improvement retains those safeguards.

Configure trusted server callers with `limits: { maxBytes, maxQuestions }`; omitted values use the defaults. Overrides must be positive safe integers. There are no public/environment-controlled overrides. These defaults allow a synthetic 50-verb × six-person set (300 questions per tense); they do not assert any official verb/tense coverage. Future upload handlers must also cap the incoming stream before buffering; this validator bounds the supplied string, not transport memory.

Results are discriminated by `success`:

```ts
{ success: true, data: validatedQuiz, warnings: [{ path, message }] }
{ success: false, errors: [{ path, message }], warnings: [] }
```

Messages intended for users are Italian. Paths use zero-based indices, e.g. `questions[12].acceptedAnswers[0]`, `questions[2].metadata.person`, `filters[0].values[0]`. `$` denotes the root (including malformed/oversized JSON). Missing persons/variants point to the advertised group or an existing question in the group. Repeated question IDs still produce errors at the repeated ID; repeated persons/variants with unique IDs do not. Parser internals and raw Zod errors are never returned. Example: `{ "path": "questions[0].correctOptionId", "message": "La risposta corretta deve indicare un'opzione esistente." }`.

All imported strings are **plain text**. `<script>…</script>`, HTML attributes and `${…}` remain inert characters; no HTML parser, evaluator or template execution is used. Future UI must render text nodes/React string children and never use `dangerouslySetInnerHTML`, `eval` or executable URLs from imported text. The validation tests verify literal React escaping, not a future quiz UI. Script-like text is not silently stripped or rewritten.

## Examples

### Publishable small mixed-format quiz

This article quiz uses both question formats within one primary category:

```json
{
  "schemaVersion": 1,
  "quiz": { "slug": "ripasso", "title": "Ripasso di grammatica", "level": "B1" },
  "edition": {
    "number": 1,
    "title": "Gruppo 1",
    "settings": { "shuffleQuestions": true, "shuffleOptions": true, "correctionMode": "after-submit" }
  },
  "filters": [],
  "questions": [
    {
      "id": "luca-1",
      "type": "multiple-choice",
      "metadata": { "category": "articoli" },
      "prompt": "Completa con l’articolo: ___ studente.",
      "options": [{ "id": "a", "text": "lo" }, { "id": "b", "text": "gli" }],
      "correctOptionId": "a",
      "explanation": "Davanti a s impura si usa l’articolo «lo»."
    },
    {
      "id": "andare-1",
      "type": "text-input",
      "metadata": { "category": "articoli" },
      "prompt": "Completa con l’articolo: ___ zaino.",
      "acceptedAnswers": ["uno"]
    }
  ]
}
```

### Complete conjugation payload

```json
{
  "schemaVersion": 1,
  "quiz": { "slug": "andare", "title": "Il verbo andare" },
  "edition": { "number": 1, "title": "Gruppo 1", "settings": { "shuffleQuestions": true, "shuffleOptions": false, "correctionMode": "after-submit" } },
  "filters": [
    { "key": "verb", "label": "Verbo", "values": ["andare"] },
    { "key": "tense", "label": "Tempo verbale", "values": ["presente"] }
  ],
  "questions": [
    { "id": "andare-io", "type": "text-input", "prompt": "Andare al presente: io", "metadata": { "verb": "andare", "tense": "presente", "person": "io" }, "acceptedAnswers": ["vado"] },
    { "id": "andare-tu", "type": "text-input", "prompt": "Andare al presente: tu", "metadata": { "verb": "andare", "tense": "presente", "person": "tu" }, "acceptedAnswers": ["vai"] },
    { "id": "andare-lui-lei", "type": "text-input", "prompt": "Andare al presente: lui/lei", "metadata": { "verb": "andare", "tense": "presente", "person": "lui/lei" }, "acceptedAnswers": ["va"] },
    { "id": "andare-noi", "type": "text-input", "prompt": "Andare al presente: noi", "metadata": { "verb": "andare", "tense": "presente", "person": "noi" }, "acceptedAnswers": ["andiamo"] },
    { "id": "andare-voi", "type": "text-input", "prompt": "Andare al presente: voi", "metadata": { "verb": "andare", "tense": "presente", "person": "voi" }, "acceptedAnswers": ["andate"] },
    { "id": "andare-loro", "type": "text-input", "prompt": "Andare al presente: loro", "metadata": { "verb": "andare", "tense": "presente", "person": "loro" }, "acceptedAnswers": ["vanno"] }
  ]
}
```

A pronoun question uses `"metadata": { "category": "direct-unstressed", "pronounVariant": "lui" }`, e.g. prompt `"Scrivi il pronome diretto atono per lui."`, accepted answers `["lo"]`. Supply all eight distinct variants for that complete category. `tests/fixtures/import-schema.ts` supplies reusable complete 6/32-item fixtures and the capacity test constructs 50 artificial verb labels; none is an official dataset.

### Invalid examples (apply these changes to a valid payload)

| Change | Result |
|---|---|
| `"schemaVersion": 2` | Unsupported version at `schemaVersion`. |
| `"questions": [{ "id": "q1", "type": "matching", "prompt": "Abbina." }]` | Unsupported type at `questions[0].type`. |
| `"correctOptionId": "c"` with only options `a`, `b` | Invalid answer reference at `questions[0].correctOptionId`. |
| `"acceptedAnswers": []` | Missing answer definitions at that question's `acceptedAnswers`. |
| Repeat a question ID or an option ID | Error at the repeated ID, even in draft mode. |
| Remove `andare-loro` from the complete example | Draft warning / publication error for missing `loro`. |
| Change `andare-loro` person to `voi` | Missing `loro`; publication fails. The additional `voi` question is valid by itself. |
| Advertise a second tense without its six questions | Draft warnings / publication failure for the missing combination. |
| `"person": "lui"` or `"pronounVariant": "lui/lei"` | Invalid metadata value; these vocabularies are distinct. |
| `"shuffleQuestions": false` | Draft warning / publication failure; no silent override. |
| `{ "schemaVersion": 1, }` | Malformed JSON, error at `$`. |

## Public projection and protected answers

After validation, the **server** calls `splitQuestionData(question)`. It returns:

- `publicQuestion`: only `id`, `type`, `prompt`, optional `metadata`, and (for multiple-choice) `options` with `id`/`text`.
- `protectedAnswer`: `questionId`, `type`, the matching `correctOptionId` or `acceptedAnswers`, plus optional `explanation`.

`lib/quiz/public-question.ts` exports the browser-safe type; `lib/quiz/metadata.ts` exports safe IDs/Italian labels. Full import schemas, validated imports and answer models stay in the server-only module. The public projection omits **all** explanations, even apparently harmless ones. Visible option text may itself be a correct answer; the private field is the reference identifying which option is correct.

Projection does not authorize publishing drafts or returning corrections. Only later authorized published-content/attempt routes may deliver public data; keys remain protected until completed-test grading or an authorized admin preview. Do not serialize the whole import or the paired projection result to the browser. Provenance, payload copies/fingerprints, collision checks and revision storage belong to later persistence/import tasks; no storage or endpoint is implemented here.

Implementation uses [Zod's documented schemas](https://zod.dev/api) and [per-parse error customization](https://zod.dev/error-customization), with project-specific semantic checks and Italian errors.


## PM3-03 — Public grouping and multi-select filters

JSON v1 is unchanged. `metadata.category` contains the existing grammatical type ID; it is not a request for a separate top-level public category. The four original direct/indirect types belong to **Pronomi personali — forme semplici** (stored primary category `pronouns`). Both historical Pronomi/Pronomi personali families participate without splitting groups or rewriting revisions. Existing technical reflexive/ne classification is retained for compatibility, without deciding future public placement or adding content/categories.

Optional database `quiz_editions.display_name` is group presentation metadata outside JSON and outside immutable snapshots. Naming a group does not alter `edition.title` in imports, drafts or historical revisions. New imports continue using their authored title as a fallback; administration can subsequently assign a public name. Copies retain their explicitly entered new title as fallback and can be named independently; correction/publication do not change an existing display name.

Practice requests use arrays of exact metadata values: e.g. `filters.category: ["direct-unstressed", "indirect-stressed"]`. OR applies inside the array; AND applies between metadata keys. Omission means unrestricted for backward-compatible API callers; an explicit empty array selects nothing and cannot start. Every key/value is server-validated against the chosen current published revision, then filtered before all-questions/one-per-slot policy. Arbitrary combinations have no count-specific code; legacy eight-per-type and conjugation six-person sampling remain. Selected filters/IDs/order are signed and immutable for grading; retry verifies the previous envelope and equivalent filter sets.

## PM3-08 — Append-only incremental import

**Aggiungi domande da JSON** targets an existing group by its management URL, separately from independent new-group import, full draft import/replacement, copying or manual correction. Supply an ordinary, strict JSON v1 document containing only the new questions. All required envelope fields remain required and structurally validated, including settings restrictions; unknown fields, malformed keys/answers/metadata, duplicate incoming IDs and duplicate filter keys/values still fail. There is no version 2 or weaker question schema.

Field handling after validation:

| Fields | Incremental behavior |
|---|---|
| `schemaVersion` | Must be 1. |
| `questions` | Append verbatim in incoming order. All metadata must match the target's immutable primary category. Duplicate IDs within incoming content or already in the chosen draft block the entire merge, with Italian IDs/paths. No renaming, updating, deletion or fuzzy deduplication. |
| `quiz` (including slug/title/description/level), `edition.number/title/settings` | Validated but ignored as destination/metadata instructions. The management target fixes family/group identity; title, shuffle/correction/selection settings and publication state are retained. Incoming family names do not select or merge persisted families. Settings in the incoming envelope must be valid for its own question content; target settings must also validate the combined content. |
| `filters` | Existing dimension order, labels and values stay intact. Same-key incoming labels must match exactly; values form an ordered union. New dimensions are permitted only when every existing and incoming question has compatible metadata. Every declared dimension also gains observed metadata values from the combined questions, even if incoming filters were omitted. Unknown/incompatible dimensions, missing metadata and duplicate declared values are errors. No existing value is removed. |

Incoming coverage warnings do not prevent an addition. The server then validates the **combined** document under normal draft rules (including 2 MiB serialized merged content and 5,000 total questions). This is separate from independent incoming coverage. Publication readiness is computed again from the combined draft with publish mode. Every advertised conjugation verb × personal tense needs all six persons; supported impersonal pairs need exactly one question; adding only andare/imperfetto to a group advertising andare/essere plus presente therefore leaves essere/imperfetto missing. Draft saving may succeed; publication cannot. No conjugations are fabricated. Original pronoun eight-variant minimums, unequal counts, all-question availability, legacy sampling and six-person conjugations are unchanged.

Legacy preview shows target draft/revision, existing/new/total counts, new verbs/tenses, resulting filters, coincident-text warnings, merged completeness paths and explicit publication readiness. Confirmation is bound to exact incoming bytes/source and the loaded target/group state. The transactional RPC rechecks the exact stored base (including protected keys), versions, active pointer and sole-draft choice, then inserts only new rows and updates filters/audit together. With no draft, the established correction-copy mechanism runs inside that same transaction. Concurrent/stale/publication conflicts require a new preview; retries cannot append the same IDs twice. Multiple drafts are refused rather than guessed. Published snapshots are never mutated.

Private `edition_revisions.incremental_imports` records each operation's incoming SHA-256/source/count/actor/time without replacing original import provenance. Entries belong to that revision and remain inspectable there after publication; later copies/corrections keep their existing source lineage rather than copying this operation log. Raw payloads/filenames are not retained. Existing server authorization/RLS, plain-text rendering, bounded UTF-8 transport and private/no-store preview boundaries apply.

### PM3-08 coverage export — separate structural manifest

**Esporta copertura del gruppo** downloads `copertura-<group UUID>-r<number>-bozza|pubblicata.json` from the independently admin-authorized `GET /api/admin/editions/[id]/coverage`. It is a **coverage manifest, not an importable JSON v1 quiz**. It deliberately has `format`/`formatVersion`, not `schemaVersion`, and no `quiz`, `edition`, question payloads or answers. Importing this report as a quiz is a structural error.

Manifest fields:

| Field | Meaning |
|---|---|
| `format`, `formatVersion` | Exactly `italiano-in-pratica/conjugation-coverage`, `1`. |
| `group` | Stable UUID `id`, descriptive public `name` using existing naming/fallback rules, immutable `category: "conjugation"`. |
| `sourceRevision` | Exact `id`, revision `number`, `status` (`draft` or `published`) and `updatedAt` version. A point-in-time source, not a live subscription. |
| `paradigm`, `requiredPersons` | Personal-only reports retain `personal-six-person` and the ordered six persons (`io`, `tu`, `lui/lei`, `noi`, `voi`, `loro`). Impersonal/mixed reports follow the S-5.3-01 extension below. |
| `coverageScope` | `observed-and-advertised-combinations`: exactly the existing validator's observed verb/tense pairs plus the Cartesian product when **both** verb and tense filters are advertised. |
| `advertisedFilters` | `verbs` and `tenses` arrays from stored filter declarations (empty if omitted), distinct from observed coverage. |
| `verbs`, `tenses` | Unique union of declared values and actual metadata values. No hardcoded vocabulary. |
| `combinations` | Each has `verb`, `tense`, six-key `personCounts`, `coveredPersons`, `missingPersons`, actual `questionCount`, and grammatical `complete`. Advertised absent personal combinations have zero counts and all six missing persons; supported impersonal combinations require one question instead. |
| `questionCount`, `coverageComplete` | Actual pool size and completeness of all observed/advertised required combinations. Alternatives increase counts, never create missing slots. This is **not** a full publication-eligibility claim. |

For example, a combination is structurally reported as:

```json
{
  "verb": "andare", "tense": "presente",
  "personCounts": { "io": 1, "tu": 1, "lui/lei": 1, "noi": 1, "voi": 1, "loro": 1 },
  "coveredPersons": ["io", "tu", "lui/lei", "noi", "voi", "loro"],
  "missingPersons": [], "questionCount": 6, "complete": true
}
```

A pair omitted from `combinations` has zero questions and is neither observed nor advertised by both stored filters. Do not silently turn such implicit Cartesian gaps into new publication requirements: existing no-filter/one-filter behavior remains unchanged. A generator can still calculate any desired expansion by taking the desired verb × tense product and looking up each person's existing count (zero for absent pairs). With andare/presente covered and desired verbs andare/essere/avere plus presente/imperfetto, five further six-person combinations require **30 new questions**, giving **36 total** at one candidate per slot. Existing alternatives require no replacement; additional alternatives must be explicitly requested with unique IDs.

Source selection shares the incremental workflow's sole-draft preference and ambiguity refusal. With no draft, export reads the retained active published revision, including withdrawn/archived groups; read-only export does not restore visibility. The selected revision ID remains pinned across metadata pagination. Group version/active pointer, source choice, revision status and revision version are checked again before download; normal app edits/publication/source changes fail with an Italian conflict. Re-export after changes or a long generation session. No two revision pools are combined.

The endpoint queries only necessary group/revision fields and question metadata through the authorized caller's RLS client. It does not query question text/options, answer keys, lifecycle/import audit or learner rows. The response is an explicit structural allowlist with private/no-store headers and a safe UUID/revision-based attachment filename. Pronoun/article groups omit the action and direct requests fail safely in Italian. No new RPC, migration, grants or policy changes are required.

The merged preview shows the same authoritative coverage as responsive cards with personal count cells **before → after**, or a single-form requirement for supported impersonal forms. Existing combinations, newly supplied combinations and declared combinations still lacking questions are labelled separately, with actual totals and missing persons. Incoming structure, append merge validity, grammatical completeness and full publication eligibility remain separate stages. Full publish-mode validation still checks settings, filters and all mandatory coverage; structurally valid incomplete drafts remain saveable and publication remains blocked.


<a id="impersonal-conjugation-paradigms"></a>

## S-5.3-01 — Personal and impersonal conjugation paradigms

The central `lib/quiz/conjugation-paradigm.ts` resolver recognizes exact, case-sensitive labels:

| Paradigm | Labels | Metadata and completeness | Attempt size per pair |
|---|---|---|---|
| `personal-six-person` | All other labels, including existing tenses, futuro semplice and congiuntivo presente | verb, tense, person; at least one candidate per six persons | Six, one random candidate per person |
| `impersonal-single-form` | `gerundio`, `participio passato` | verb and tense, no person; exactly one question per pair | One |

Gerundio requests the **simple** gerund. Participio passato requests the **masculine singular dictionary form**, with no gender/number agreement. Linguistic correctness still requires admin review; the validator cannot infer grammar from answer strings. Missing/fake/contradictory metadata and duplicate IDs are structural errors. Missing or duplicate impersonal combinations warn in valid drafts and block publication. Existing personal alternatives remain valid; they cannot substitute for missing persons. Both observed pairs and the advertised verb × tense product use the same rules. One verb with three personal tenses and both impersonal forms requires 20 questions at one candidate per slot; two verbs require 40.

Complete importable one-form example (illustrative, not an educational dataset):

```json
{
  "schemaVersion": 1,
  "quiz": { "slug": "coniugazioni", "title": "Coniugazioni" },
  "edition": { "number": 1, "title": "Coniugazioni — Risposta scritta", "settings": { "shuffleQuestions": true, "shuffleOptions": false, "correctionMode": "after-submit" } },
  "filters": [
    { "key": "verb", "label": "Verbo", "values": ["andare"] },
    { "key": "tense", "label": "Tempo verbale", "values": ["gerundio"] }
  ],
  "questions": [
    { "id": "andare-gerundio", "type": "text-input", "prompt": "Scrivi il gerundio del verbo «andare».", "metadata": { "verb": "andare", "tense": "gerundio" }, "acceptedAnswers": ["andando"] }
  ]
}
```

For participles use e.g. metadata `{ "verb": "fare", "tense": "participio passato" }`, a prompt requesting masculine singular, and accepted answers `["fatto"]`. Do not add `paradigm`, fake person values, or a new question type.

Use **Aggiungi domande da JSON** on the existing conjugation group. A generic grammar collection must change each incoming question's metadata to verb/tense conjugation metadata (remove the generic `category` rather than relying on the title), omit person for supported impersonal forms, and use omitted/`one-per-slot` settings. Keep the full v1 envelope and unique IDs. Use verb/tense filters with the target's exact labels; omit generic category/person filters. A declared person filter requires person on every question, so it cannot describe a mixed personal/impersonal collection. If the target has such a filter, an explicit draft filter edit is required first; incremental append never silently removes existing filters. The destination management URL fixes the target group; incoming quiz/edition identity never redirects the append. Published revisions remain unchanged until explicit publication of the resulting draft. Every newly advertised verb/form pair must be supplied.

Preparation offers only metadata values actually present in the published revision. Person controls are absent from public conjugation setup; person-free prompts stay intact and show no fabricated person. Counts use the trusted selector. One-question progress, grading (0/1 = 0%, 1/1 = 100%), correction, retry and saved history reuse existing architecture. Retry has a fresh identity even when its sole question cannot change order. Old revision IDs, IDs/keys and stored grades are never rewritten or regraded.

Coverage manifest v1 retains existing personal-only fields unchanged. Top-level `paradigm` is `personal-six-person`, `impersonal-single-form`, or `mixed`; top-level `requiredPersons` is empty for wholly impersonal reports, otherwise the original six. Impersonal combinations add `paradigm: "impersonal-single-form"` and `requiredCount: 1`; their actual `questionCount` determines completeness and `coveredPersons`/`missingPersons` are empty. The legacy six-key `personCounts` remains zero for those combinations and conveys no grammatical-person requirement. Admin preview displays a single-form requirement in place of person cells.

Future supported impersonal labels require a controlled resolver change, the matching database category-guard migration and tests/documentation; do not reinterpret arbitrary unknown labels. No new grammar framework, content migration, automatic republishing or historical regrading is required. The database migration only extends its existing category check; it does not alter rows, RLS or grants.

For later activation, use the [local migration preflight, application, guard probes and recovery procedure](README.md#impersonal-migration-activation). Code/SQL publication, database activation, educational import and explicit content publication are separate stages; this review applies no everyday migration or content changes.

## S-QUIZ-01 — Attempt size is not an import setting

Conjugation preparation offers 12/24/48 questions or **Tutte le domande disponibili**. This adds no JSON v1 field or publication requirement. Existing `questionSelection` remains revision-pinned and conjugations still require `one-per-slot`. Personal combinations always contribute six sampled person slots; supported impersonal combinations contribute one question. Numerical sizes require an exact sum of whole eligible combinations (`6p + i`), never truncated personal paradigms. Tutte retains every eligible combination with one sampled question per required slot, including existing random alternatives; it never means every stored variant. See README for defaults, filter fallback, signed server validation and fresh retry behavior. Pronouns and generic grammar are unchanged.


## S-SUBTOPIC-01 — Optional subtopic metadata and labels

This compatible v1 extension adds `metadata.subtopic` and optional filter key `subtopic`. Generic questions in one group still share one category, for example `{"category":"preposizioni","subtopic":"preposizioni-di-tempo"}`. A subtopic is an optional string of 1–120 characters matching `^[a-z0-9]+(-[a-z0-9]+)*$`; no whitespace, uppercase, accents, underscores or empty/null values. Server validation matches the installed `20261109000000_question_subtopic_metadata.sql` constraint. All former keys and rules remain valid. No historical JSON is rewritten.

A filter may declare readable labels using the optional array below. `labels` is allowed only on the subtopic filter; each value must exist in `values`, appear at most once and have a nonblank Italian label. Conflicting/ambiguous labels fail validation, including names that differ only by case, Unicode normalization or repeated whitespace and collisions with **Senza sottoargomento** when mixed content needs that choice. Omitted labels derive readable text from the slug. Display order is Italian alphabetical order with stable ID tie-breaking; IDs should be retained across revisions even when labels change.

```text
{"key":"subtopic","label":"Sottoargomenti","values":["preposizioni-di-tempo"],"labels":[{"value":"preposizioni-di-tempo","label":"Preposizioni di tempo"}]}
```

Unlike mandatory conjugation dimensions, missing subtopic metadata is valid even when a subtopic filter is declared: it belongs to the explicit **Senza sottoargomento** practice pool. The reserved attempt-only value `__unassigned` is never stored in metadata or declared import values. Entirely unsubdivided groups offer no extra selector; omitted attempt filters preserve legacy unrestricted behavior. Explicit empty arrays select nothing. Subtopic filtering is available for generic grammar only; specialized conjugation/pronoun requests reject it and retain coverage/sampling rules.

Legacy conversion is a separate explicitly confirmed admin operation, not parser auto-detection. Only a structurally valid generic document rejected solely for multiple categories qualifies. Source names are accent-folded/lowercased and punctuation runs become hyphens; collisions, empty/overlong IDs or existing subtopics require source correction. Original names become validated filter labels. Every question retains its other fields, with `category` replaced by the explicit destination and the original distinction stored in `subtopic`; the category filter becomes a subtopic declaration. All ordinary v1 validation and limits run again, including 2 MiB for raw/normalized data and 5,000 questions. Reserved pronoun/conjugation destinations and existing-family category mismatches are refused. Preview is admin-only and read-only, reports target/counts/names/IDs and lets the administrator inspect normalized questions with the shared renderer. Saving a subtopic import requires its ten-minute HMAC-bound preview token for the same raw bytes, action, source and conversion parameters; the server revalidates before ordinary atomic draft persistence. Publication remains a separate fresh validation/action. Incremental imports preserve declarations and reject label conflicts; legacy conversion is provided through the full import workflow.

The attempt context remains version 1. Large contexts (over 32 KiB JSON) use raw DEFLATE behind an opaque `z_` prefix, signed with the existing session-bound HMAC. Verification checks the signature before bounded decompression (2 MiB output); legacy uncompressed envelopes remain valid. This lets the 1,770-question collection retry within the unchanged 64 KiB start/retry transport bound without truncating IDs or increasing limits. Grading and correction payloads remain unchanged. Very long IDs/larger future pools can still hit documented transport bounds and fail explicitly.


## S-QUIZ-02 — Runtime size for independent questions

This is an attempt option, **not a JSON v1 import field**. The revision’s selection policy still defines the eligible structure. Independent groups offer `12 | 24 | 48 | "all"` (preparation default 24), then sample uniformly without replacement **after** confirmed filters/subtopics. Numeric result is `min(size, eligibleCount)`; All includes the whole eligible union, with an Italian warning above 100 questions. Empty selections block. Generic grammar needs no additional setting; explicit `all-questions` pronouns are compatible. Conjugation combinations and legacy one-per-slot pronouns keep their specialized coverage/selection unchanged.

The server validates and signs size/filters/IDs/order/revision. Omitted size retains legacy behavior. Retry preserves size and subtopics under the existing current-published-revision policy and may overlap the previous sample; original grading/history remain pinned. Public preparation exposes only counts and capability, never protected answers. The existing ID-bearing submission, scorer and persistence contract remain unchanged, with exact signed membership/count/option validation. Start/retry retain their 64 KiB request cap; completed submissions retain 2 MiB, 5,000 answers and 10,000 code units per answer. Signed-context decompression stays authenticated first and capped at 2 MiB; issuance rejects raw contexts above that same cap, even when their compressed requests fit. See SPEC 5.2.1 for bounded transport and stale-count behavior. No educational payload, database migration or published revision rewrite is required.


## S-CONJ-CAP-01 — Upload versus complete revision capacity

JSON v1 is unchanged. An individual full or incremental upload permits at most **5,000 questions / 2 MiB raw UTF-8**. Legacy complete reconstructed revisions, editor snapshots, merged additions and publication validation permit **6,000 stored questions / 2 MiB compact UTF-8**, uniformly across categories. These are legacy workflow bounds, not limits on immutable-version collections; see S-QS-06 below. Existing IDs, answer references, metadata, filter membership, coverage, provenance and publication checks remain strict. This supersedes older 5,000-total revision wording only; no byte budget increases.

`validateQuizJson` retains upload limits. On the legacy backend, `validateRevisionJson` applies revision limits to server reconstruction, editing, combined append proposals and publication. The versions backend uses bounded incremental structural validation and later complete collection certification. Raw editor HTTP bodies remain 2 MiB. SQL append/save independently cap revision count at 6,000; compact byte enforcement stays in the application. PostgreSQL JSONB text adds spaces and cannot substitute for `Buffer.byteLength(JSON.stringify(document), "utf8")`. Publication revalidates the exact stored snapshot, not earlier warnings or client claims.

`20261113000000_revision_capacity.sql` changes only two count literals, preserving signatures, ownership/ACLs, SECURITY INVOKER, search paths, deadlines, authorization, locks and atomicity. Owner-authorized installation into everyday LOCAL increases the verified ledger **25 → 26**; no other migration or content action is applied. Published originals and historical attempts retain their exact revision, keys, order and grade.

Attempt size is separate: at most **5,000 selected questions**; issuance rejects larger selections with Italian **413 before signing**, never truncation. Start/retry remains 64 KiB, raw context/HMAC-before-inflate remains 2 MiB, submission remains 2 MiB/5,000 answers/10,000 code units per answer. Numeric 12/24/48 and filtered All preserve existing sampling. Larger full All requires separately approved submission work.

Measured reference revision `930f197c-981c-4952-88ba-be07bdbc786f` has **4,560 text-input questions / 81 verbs**, compact **1,776,603 bytes**. The source-field-preserving prospective model uses 616 extra questions and conservative 40-character verb/formal-person/polarity metadata: **5,176 rows / 2,026,873 bytes**. It excludes finalized filter changes and leaves only **70,279 bytes (3.35%)**, about 114 extra serialized bytes per incoming question before shared overhead. Additional metadata, prompts or explanations can exceed 2 MiB. Final schema support, conversion/linguistic review and exact merged-byte validation are prerequisites to import; no educational JSON is converted or imported in this task. Existing alternatives mean **4,536 current / 5,152 prospective sampled slots**; future unfiltered All is count-invalid. Original source bytes remain unchanged.

## S-CONJ-IMP-01 — Imperativo nel gruppo di coniugazioni

This owner-authorized extension supersedes the six-person fallback for the exact tense `imperativo` only. JSON v1 gains optional `metadata.polarity: "affirmative" | "negative"`, mandatory for imperative questions and forbidden elsewhere. The formal person is the distinct, case-sensitive `Lei`; imperative persons are exactly `tu`, `Lei`, `noi`, `voi`. Personal tenses keep `lui/lei` and their original six persons; gerundio/participio passato still omit person. Unknown tense labels retain the legacy six-person interpretation.

Imperative coverage is two separate four-person blocks per supported verb. Both polarities must be complete before publication; missing slots warn in drafts and block publication. Alternative candidates remain permitted per slot. Optional filter `polarity`, label **Forma dell’imperativo**, declares `affirmative` and `negative`; unlike ordinary required dimensions it applies only to imperative questions in mixed revisions. Non-imperative questions omit it. No runtime-only `both` value is stored or accepted in import/request metadata.

```text
{"id":"imp-andare-tu","type":"text-input","prompt":"Scrivi l’imperativo affermativo di andare per tu.","metadata":{"verb":"andare","tense":"imperativo","person":"tu","polarity":"affirmative"},"acceptedAnswers":["va'","va’","vai"]}
```

The maintained paradigm excludes imperative pairs for `potere`, `dovere`, `bastare`, `appartenere`, including advertised Cartesian products, without manufacturing missing slots. Other missing supported pairs still block publication/start. Public setup offers **Entrambi** (default), **Affermativo**, **Negativo**. One verb gives eight questions for both, four for one polarity; polarity does not remove other selected tenses. Numeric 12/24/48 sizes select whole 6/4/1 blocks. With no imperative, the existing proportional 6/1 algorithm is unchanged. With imperative, shuffled blocks plus bounded reachable-sum selection choose an exact feasible sum; equal-cost blocks are exchangeable, without promising uniformity over all mixed subsets. All samples every eligible block and never truncates. The unchanged trusted 5,000-question issuance cap applies; preparation displays a clear Italian error above the cap.

Coverage/export adds `imperative-four-person`, per-combination `polarity`, `requiredCount: 4`, and exactly four person-count keys for imperative blocks. Mixed top-level required persons include `Lei` when present; personal/impersonal-only manifests retain their old fields.

Owner-authorized installation of `20261114000000_imperative_conjugations.sql` into everyday LOCAL is complete (26 → 27 migrations). It extends only the metadata CHECK and category guard; post-install read-only comparisons preserve all educational/history rows, prior migration records, RLS, grants and other security definitions. Hosted activation is not performed. Educational import and publication remain separate owner actions. Use the existing group's **Aggiungi domande** workflow, not a new group. The audited derivative and measured final merge are described in [the linguistic and capacity report](docs/imperativo-audit.md). Original source and published snapshots remain unchanged.

## S-QUIZ-PRESENTATION-01 — Prompt authoring and explicit simplification proposals

Keep a concise, self-contained main `prompt`. Prefer the sentence with its blank over redundant instructions such as `Completa:`. Retain verb, tense/mood, grammatical person, imperative polarity, pronoun category, transformation directions and all context needed for a unique answer. A question asking the learner to identify a correct sentence still needs that instruction.

An optional secondary note remains part of the same plain-text field, using the existing exact newline convention:

```json
"prompt": "Il responsabile telefonerà ___ sei mesi.\nNota: Il momento è nel futuro rispetto a ora."
```

There is **no separate `note` JSON property**. Keep meaningful sentence/transformation line breaks. Inline `Indizio:` and noncanonical note markers stay authored text. Shared practice, protected previews and corrections preserve line breaks and show a marked note in smaller subdued text; historical corrections always retain the original wording.

Full-import previews can propose removal of only exact redundant prefixes from a capitalized, punctuated single-line sentence containing one `___` blank. Version 1 excludes conjugation metadata and potentially meaningful grammatical/transformation instructions. Unknown or ambiguous instructions remain unchanged with explicit review feedback. This is a conservative proposal, not linguistic certification: administrators must inspect both versions. Original text is the default. Selecting simplification requires a fresh protected preview, whose confirmation binds the source bytes, action, conversion, simplification choice and rule version. Saving creates only a draft and retains the original upload fingerprint; publication still requires explicit action and authoritative validation. IDs, answers, options, explanations and metadata are never transformed.

Incremental previews show the same proposals for incoming questions but never apply them or replace existing IDs: revise the incoming JSON and preview again. Existing published wording must use the established full `draft-revision` or correction workflow, with immutable old revisions and original historical grades. Upload/revision limits remain unchanged; a stored revision larger than the full-upload limit cannot be replaced by uploading a split or truncated candidate.


Rule version 2 also recognizes the four owner-reviewed direct-stressed pronoun contexts (`io`, `tu`, `noi`, `voi`) contrasting who is available and ending in `: scegli ___!`. With matching typed-question category/variant metadata and the exact `Completa la frase: ` prefix, only that prefix is proposed for removal. The embedded `scegli`, contrast, blank, punctuation and optional note stay verbatim. Other occurrences of instruction words still require review; this is not a general exception for `scegli`.


## S-QS-06 — Incremental immutable-version collections (dormant)

The owner-approved SPEC S-QS-06 amendment supersedes whole-revision limits and synchronous first-fork semantics **only for the new versions backend**. JSON remains version 1 with every existing required envelope/question field, metadata vocabulary, accepted answer and optional-property distinction preserved. Ordinary requests/uploads remain bounded at 2 MiB; each incoming batch contains at most 5,000 questions. Edit operations allow at most 100 items/2 MiB. Collections have no fixed aggregate question/JSON-size ceiling. Legacy full-document workflows retain 6,000/2 MiB safeguards and cannot be used to replace versions content. Attempt and grading limits do not change.

New content appends by stable ID in incoming order. Existing draft IDs conflict even when identical, except exact committed operation replay. Explicit correction retains the logical ID and points to a new immutable version; exact same-group/same-ID content can reuse an earlier version, including its complete ordered answer array. No existing content is resubmitted with a batch. Target URL and authoritative settings/category determine destination; incoming identity fields never redirect an append. Compatible declarations are unioned in stable order; incompatible labels/metadata fail.

Forks are hidden, resumable reference copies with committed generation-bound cursors, independent of atomic subsequent batches. `draft_copy_jobs.complete` means copy integrity, while `revision_storage` remains `versions/copying` without publication evidence. A completed import does not establish educational completeness. The incremental validator applies the same strict v1 Zod structural schema and bounded observed-block warnings; advertised Cartesian coverage is paged in administration and requires complete generation-bound validation before publication in S-QS-07. No client validation flag can authorize publication.

Protected previews/editors use at most 100 items/512 KiB pages, with a single historical item up to 2 MiB. Metadata/coverage/history reports use at most 100 records/128 KiB. Export parts are ordinary v1 draft-import JSON, at most 5,000 questions/2 MiB, with only declarations relevant to the part. A structural manifest binds revision/generation/order/hash and points to separately paged original declarations/labels; a part does not claim standalone publication coverage. No automatic reassembly/import or publication is performed. See [the import runbook](docs/question-storage-imports.md) for receipts, cursor binding, resume and disabled operational boundaries.
