# SaidTwice architecture

SaidTwice runs on one computer for one student. A React app talks to a FastAPI process over HTTP and a classroom audio WebSocket. PostgreSQL stores course records, passages, review history, and the knowledge graph. The backend keeps original files under `data/`.

## Where changes belong

| Area | Responsibility |
| --- | --- |
| [App shell](../frontend/src/app/App.tsx) | Routes, active course, and language context. |
| [Features](../frontend/src/features/) | Page state and interactions. Reuse [UI components](../frontend/src/shared/ui/) and [typed API clients](../frontend/src/shared/api/) across features. |
| [API](../backend/app/api/) and [contracts](../backend/app/contracts/) | HTTP and WebSocket handling, validation, dependency injection, and error mapping. |
| [Services](../backend/app/services/) | Course boundaries, business decisions, state changes, and transaction ownership. |
| [Persistence](../backend/app/persistence/) | SQLAlchemy models, sessions, and reusable batch queries. |
| [Integrations](../backend/app/integrations/) | Read-only Canvas requests, model CLIs, and local speaker processing. |

Dependencies flow from API handlers to services, then to persistence and integrations. Services can run simple queries directly. Keep FastAPI imports and protocol details out of the service layer.

## Today

All routes use the same workspace navigation. Its only selection is the current page. The workspace course is shown as a short label with access to the full name. Courses changes the workspace selection. Settings owns the interface language. The course picker in the Today toolbar filters only the schedule and keeps its selection in the URL.

[Today](../frontend/src/features/today/TodayPage.tsx) opens a rolling seven-day schedule for every visible course. Date, view and course filters live in the URL. They do not set the workspace course. The four views use one [calendar](../frontend/src/features/today/calendar.ts) per loaded schedule. A term uses the dated extent of courses with a shared term and merges overlapping ranges. These dates describe the records available locally. The academic calendar may cover a longer period.

The read-only [agenda service](../backend/app/services/agenda.py) reads up to 100 visible courses per cursor page, reuses the four local class schedule queries, then reads dated assessments. Canvas quiz pairs require matching course, linked quiz ID and due time. Attendance markers must match a known class boundary and have no sign of a required submission. A due time alone never establishes a class. The response flags more than 10,000 dated items per batch. This read runs independently of the study task and exam plan API.

Run [calendar tests](../backend/tests/test_agenda.py) on isolated PostgreSQL and `node qa/check_phase5_cross_course.cjs` with Vite on port 5173. A nonempty agenda page takes six queries at 10 and 100 courses, including serialization. Switching views and filtering use the loaded records.

## Canvas auto-sync

The local FastAPI process owns one [worker](../backend/app/services/canvas_auto.py). Browser tabs only signal activity and read local revision timestamps. [Permission and scheduling](../backend/app/services/canvas_schedule.py) bind consent to the configured Canvas connection and evaluate course dates, per-course choices, retry delays and last successful checks. Run one API process for this single-user workspace. The worker stops with the service. A later start picks up overdue work without replaying missed intervals.

Manual checks and background checks share the [importer](../backend/app/services/canvas_import.py), one lock per course and bounded transfers. A light check reads assignments, announcements and quizzes. A regular scan also revisits earlier pages and file descriptors. Full verification fetches supported, accessible originals even when timestamps and size match. Failed requests keep prior evidence. A successful broader scan also satisfies narrower checks. [Change tracking](../backend/app/services/canvas_changes.py) compares the previous course snapshot and saves revisions alongside the imported rows. Reading a notice and reviewing affected citations are independent student actions. Sync never requests inference.

Run [scheduler tests](../backend/tests/test_canvas_auto.py) with isolated PostgreSQL and [browser checks](../qa/check_canvas_auto.cjs) with Vite. The browser check intercepts API requests and uses synthetic course data.

### Personal assessment records

Settings lets the student check the scope of automatic access, see which courses include personal work and change those grants individually. A newly linked course starts with personal records off. The [course grant](../backend/app/services/canvas_schedule.py) requires an active connection and explicit permission for that course. Turning off the course or global sync removes the grant. Reauthorizing a different connection requires an explicit selection. Previously saved records stay local. A sync grant never authorizes inference.

An authorized light or broader scan checks all current-user submissions, including earlier weeks. The submission-status-only action stays separate. [Attempt projection](../backend/app/services/canvas_attempts.py) admits posted, graded work. It checks owner, assignment and quiz identities, retrieves the presented questions by attempt, joins responses by question ID and keeps per-question comments, submission comments and rubric ratings separate. One-time or hidden review and external tools can limit detail. Discussion entries are restricted to the student. Unsupported media, inaccessible files and files over 20 MiB are recorded as unavailable. Original uploads and feedback attachments are stored by content hash under the ignored local data directory. No archive is opened.

[Record storage](../backend/app/services/canvas_records.py) compares the actual visible content with the most recent revision for that course, student and assignment. Reverting a score or clearing a comment creates a new revision. A failed read leaves prior observations intact and schedules a retry. Partial rows carry a flag. The sync checks the grant again in the same transaction as the checkpoint and bulk insert. Settings exposes counts and course updates disclose only the change type and task title. Sync keeps personal content outside the materials catalog and source passages. Sharing selected evidence through Student Model requires a separate explicit confirmation. Polling can capture only states still visible at check time.

[PostgreSQL regression](../backend/tests/test_canvas_records.py) measures the full HTTP request at 10 and 100 assignments. Both sizes use 13 statements for the first sync, 9 for the unchanged repeat and 5 to load settings with undated courses. At three synthetic courses with 100 assignments and ten revisions each, the latest-revision plan scanned 3,000 rows, grouped 1,000 matching rows and used 100 primary-key probes to project 100 digests and file lists. The local run took 0.59 ms with 803 shared buffer hits. The database work completes before Canvas requests resume.

## How a lesson becomes a map

1. **Collect sources.** Canvas sync and manual uploads create materials with individually addressable passages. A passage keeps its source location. Resyncs must preserve student decisions, attempts, and evidence links.
2. **Capture classroom context.** The [class schedule](../backend/app/services/class_schedule.py) combines course data, saved plans, and notices. Classroom discussion can use a prepared brief, recent turns, and an optional screenshot. The [recap service](../backend/app/services/class_recap.py) checks timestamps and slide references against the session. Students choose highlights and whether to include the full transcript in a saved source.
3. **Preview a map.** [Map generation](../backend/app/services/map_generation.py) loads the selected course’s transcript passages, document excerpts, and available grading criteria. It releases the database transaction before calling the selected CLI. The service checks returned IDs and quotations against the input. A preview stays separate from the active graph until accepted.
4. **Keep evidence distinct from study advice.** AI suggestions start unverified. A professor’s exam mention, a concept’s teaching priority, its learning difficulty, and the student’s chosen exam scope are separate decisions. Applying a guide must preserve explicit scope and previous evidence.
5. **Review across weeks.** The [graph service](../backend/app/services/graph.py) returns groups, concepts, relations, and ordered routes. Saved lesson reviews take precedence over inferred weeks for the same date. Review links connect lesson and overview concepts separately from subject relationships. [Knowledge](../frontend/src/features/knowledge/) renders these records and loads detail on demand. Knowledge recall, Practice, and Exam Prep use the same concept IDs.

## Professor Model

The same map request extracts teaching sequences. [Class evidence](../backend/app/services/class_evidence.py) validates original passage IDs per source. Map acceptance writes one versioned index per material in the graph transaction. Only references and their roles are retained in this index. No summary, student feedback note or generated solution is reused as source text. The material PK and content hash scope reuse, with a rules version and revision for invalidation. Reprocessing identical traces keeps the revision. Rules v2 identify unresolved references. These and partially visible sequences keep their text in local snapshots. The synthesis receives blank slots grouped separately. These slots cannot support claims, actions or positive material reviews.

[Source preparation](../backend/app/services/professor_sources.py) batches the selected course's current metadata, passages and task context. It rebinds evidence to this request's authorized passages only for sources selected as classes. Unavailable indexes use ordinary excerpts. Each new profile separately accounts for every document in `source_use`. The service checks document coverage, reference ownership and unchanged source and index versions before publication. Stored snapshots support earlier reports without regenerating older data.

Run `backend/tests/test_class_evidence.py` with the isolated PostgreSQL suite. At 10 and 100 teaching passages in a single lesson, the two-concept fixture uses 5 SQL statements for preview, 18 for graph acceptance including bulk evidence publication, 2 for the catalog, 9 for synthesis including the return read, 3 for the overview, and 2 for evidence. The model call runs outside the transaction.

[Professor Insights](PROFESSOR_MODEL.md) opens a five-part course overview. Each skill groups independently cited actions. Each action names a setting, basis, performance and boundary. The [course service](../backend/app/services/professor_model.py) checks the document role and task wording for direct and historical claims. It consumes a one-use request for explicitly selected materials, releases the transaction before document parsing and model generation, and publishes a separate course report. Source snapshots load on demand. The latest completed report survives failed attempts. The [topic service](../backend/app/services/insights.py) keeps map-based observations and student annotations under Evidence. A new map leaves the course report intact. Neither pathway changes mastery, grade or exam scope. Run the professor model and professor insights tests in the isolated PostgreSQL database and the corresponding browser checks in `qa/`.

## Office Hours

The [course tutor](../backend/app/services/office_hours/tutor.py) reads current material passages and linked concepts using one revision check and two additional batches on a cache miss. The in-process course index is invalidated by changes to the course, materials, passages, references, file links or concepts. The database transaction ends before document parsing, retrieval or any model work. A course exceeding 25,000 joined source rows, 4,000 concepts or 24 million passage characters is rejected. No new tables are required.

The local Node.js retriever ranks course passages, combining lexical matches, course links, bilingual concept names and recent references. It can work without a graph. An optional local dictionary at <code>data/office-hours/lexicon.json</code> expands terms. Scanned documents need extracted text or a matching <code>ocr-{course}-{material}.json</code> cache with the document SHA-256 and an array of page strings in local PDF order. Restart the API after replacing these local assets. Restricted access details, recognized assessment files and material without usable text are excluded. Document types use metadata and filename cues, so inspect the linked text for ambiguous attributions.

The [browser](../frontend/src/features/lens/OfficeHours.tsx) sends one ticket per explicit submission. A temporary, tool-disabled Codex process handles one active topic. Reuse requires the current key and a matching course and exchange fingerprint. Unchanged evidence is referenced by stable IDs. A new process gets full selected excerpts. After compaction the next turn refreshes excerpts. Up to three learning notes help the tutor vary its approach. They never serve as evidence. No second classifier, automatic inference retry, grade update or chat table is involved.

For offline checks use <code>backend/tests/test_office_hours.py</code> against the isolated test database and <code>node qa/check_office_hours.cjs</code> against the running web client. The browser check intercepts every API request and supports <code>SAIDTWICE_TEST_SITE</code> for an alternate local address.

## After-class Practice

The [Practice page](../frontend/src/features/practice/PracticePage.tsx) opens a lesson set. The [bank](../backend/app/services/checks/bank.py) reads the current course through the shared local source index and two batched queries for notes and edges. Dated lesson analyses take priority. Where none exist, it uses Knowledge's inferred lessons or one undated course set. It derives the set on access, so a map update needs no separate job. Course and input signatures select saved variants and the matching session. The bounds are those of the local index plus 16,000 edges. The UI receives a compact list and one displayed card at a time.

[Composition](../backend/app/services/checks/questions.py) groups related notes into matches and preserves individual targets. [Session logic](../backend/app/services/checks/session.py) owns ordering, feedback, the time budget and next-day review. Only a submitted response updates the tested level. Each lesson has at most 14 main questions and a round has up to 16 cards including retries. The server shuffles options and returns the solution after submission. A conditional update on the lesson version and step protects concurrent tabs. The selected form stays fixed while new variants go into reserve. Source edits produce a fresh version and keep earlier records. Office Hours records local concept and citation IDs for up to 320 completed turns. This changes priority only.

The [refill service](../backend/app/services/checks/refill.py) interleaves open gaps across lessons, up to 12 targets per explicit approval. It submits short summaries, related IDs and up to two linked excerpts per target through an ephemeral, tool-disabled OpenAI Codex CLI call. A single-use ticket is committed before the call. No answers or chats are part of the batch. After the call, the service rechecks the input and accepts only playable questions with supporting IDs for their target. Failure leaves the local set usable. Opening Practice, checking a response, changing languages and viewing progress never call a provider.

The standalone Study entry has been removed. Knowledge owns active recall at `/knowledge/recall`. Exam Prep owns longer written practice at `/exam/application`. Existing self-assessment records remain separate from the two daily check levels. Run `backend/tests/test_lesson_checks.py` with an isolated PostgreSQL database and `node qa/check_lesson_checks.cjs` with the web client.

## Student Model

The [Knowledge dialog](../frontend/src/features/knowledge/StudentModel.tsx) compares expectations, demonstrated performance and a next step. Each skill links to selected evidence and optionally one map concept. Depth runs from recognizing a concept through designing something. Unknown remains separate. An estimate applies only to the selected tasks. Nothing writes to the graph, Practice levels, grades or Canvas.

The [local source service](../backend/app/services/student_sources.py) offers up to 100 released records with attempts under the active course grant and 50 graded personal mocks or retests. It selects the latest assignment revision before checking release status and omits ambiguous owners, prohibited tasks and example papers. The Practice option uses submitted check outcomes, including corrections and hints. Opening a report and previewing up to 20 selections run locally. The submitted PDF text path checks the stored hash and excludes feedback files. Private submissions remain outside the teaching library.

The [review service](../backend/app/services/student.py) uses a separate per-call confirmation for one isolated Codex CLI request with the previewed text, teaching standards and map. No inference runs on a sync, a page visit or a language change. The service checks the preview digest, consumes a unique ticket before waiting, validates cited record and concept IDs, and rechecks inputs before publication. A failed call leaves the last complete result available. Migration 0048 stores private snapshots and defers the underlying evidence until explicitly requested. A course snapshot may also originate from existing study notes and is labelled accordingly.

The [review contract](../backend/app/contracts/student.py) separates specific grader corrections from aggregate skills. The same request must account for every distinct nonempty line of Canvas feedback in each selected record. Question feedback stays with its answer. Overall comments and rubric feedback on a quiz get a separate record. A short verbatim excerpt must identify one paragraph within the cited record. Each correction yields one or more independent findings. Praise, logistics and unclear feedback yield none. A missing paragraph, conflicting classification or unverifiable citation blocks publication. The check verifies source coverage, while interpreting multiple issues within prose still requires judgment.

Saved findings point to an immutable record and paragraph. The UI highlights that passage on demand and reuses the loaded evidence within a report. Corrections describe that submission and carry no mastery rating. Earlier snapshots remain readable without generating feedback on open.

[PostgreSQL tests](../backend/tests/test_student.py) cover identity boundaries, grade changes, masked contacts, invalid attribution, stale results, deduplication, personal mock and Practice evidence. The overview takes seven statements with either 10 or 100 records in the no-map, no-report fixture. Map edges and existing professor sources use batched reads. [Browser tests](../qa/check_student_model.cjs) use synthetic inputs and intercept every API request.

## Exam Prep

The [exam workspace](../frontend/src/features/exam/ExamPrepPage.tsx) uses the [paper API](../backend/app/api/exam_paper.py) under a course and assessment. The plan and the local question bank remain available through assessment settings. The [context builder](../backend/app/services/papers/context.py) reads current selected passages, classroom evidence, rubrics, the linked graph and explicit scope. The optional Professor Model is secondary when course requirements change. The builder never reads Canvas attempt records. The user reviews materials before each generation.

The [generation service](../backend/app/services/papers/generation.py) commits a single-use permission before the external wait. It rechecks the context after inference, verifies source IDs, question structure, score totals, concept membership and normalized prompts against the last 12 papers. Semantic novelty and grading judgments still need human review. The [provider](../backend/app/integrations/exam_paper.py) uses one isolated Codex CLI turn for each authorized generation or written grading operation. Reads, language switches, expiry and retries of a draft save cannot authorize inference.

The [attempt service](../backend/app/services/papers/attempts.py) owns the server deadline, pause state, versioned saves and grading. A submitted attempt is locked even when grading fails. Choice and decimal keys are scored locally. The score and missed subparts are committed together. Retests use the missed criteria and preserve the initial score. A full-credit retest closes its parent item. Example records stay outside personal mistakes and no paper updates mastery or writes to Canvas.

Migration 0047 adds the [paper tables](../backend/app/persistence/exam_paper.py). The history and mistake queries use cursor pages of 50 plus one lookahead. [PostgreSQL regression tests](../backend/tests/test_exam_papers.py) cover scope changes during a provider call, one-time permissions, isolation, timer transitions, failed grading, retests, query counts and query plans. With 10 and 100 papers and no course report, the desk ran five statements in each case. Optional report and material reads are batched.

## Database checks

- Scope every read and write to a course or a verified parent. Test cross-course access and missing sources.
- Bound lists and use deterministic ordering. Project only the required columns. Batch related rows and avoid per-item SQL, including during serialization.
- Count SQL statements through the full response with 10 and 100 records in the same page or batch. Inspect rows, loops, and buffers with `EXPLAIN (ANALYZE, BUFFERS)` on representative data. Use an isolated database for write plans.
- Keep transactions short. Release them before network calls, CLI execution, file parsing, or transcription. Recheck that inputs are still current before committing results.
- Use [Alembic migrations](../backend/alembic/versions/) for schema and index changes. Verify both upgrades and fresh installs. Keep tests on a separate PostgreSQL database.

## Boundaries and verification

Keep credentials in backend [settings](../backend/app/core/config.py). The browser receives availability information. Confirm model requests explicitly and treat uploaded text, images, and model output as untrusted. Transcription runs locally. Selected text or images can leave the device through a model provider.

See [setup and tests](../README.md#development), the [backend suite](../backend/tests/), and [browser checks](../qa/). The study workflow checks use a synthetic lesson in an isolated database. They require no student files, Canvas account, or model calls.
