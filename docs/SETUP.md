# Set up SaidTwice

[Product overview](../README.md) · [中文介绍](../README.zh-CN.md) · [Canvas](#connect-canvas) · [AI settings](#privacy-and-ai) · [Tests](#development)

## Run locally

You’ll need **Python 3.12**, **Node.js 22.12+** with npm, and **Docker Compose** for PostgreSQL 16. Clone this repository using **Code → HTTPS** or download the ZIP and extract it. Open Windows PowerShell in the project folder.

<details>
<summary>Already have courses from an earlier version?</summary>

Keep your existing folder, `.env`, and `data/`. The original database credentials and volume still work. If you rename the folder, set `COMPOSE_PROJECT_NAME` in `.env` to the previous Compose project name before starting Docker. Otherwise Compose may start an empty volume. Run `docker compose ls -a` to check the project name. Keep the existing volume.

For development, change only the database name at the end of `TEST_DATABASE_URL` to `saidtwice_test` before running the test setup. Leave `DATABASE_URL` unchanged.

</details>

**1. Set up PostgreSQL.** This creates a local password on first run and leaves an existing `.env` alone.

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    $password = py -3.12 -c "import secrets; print(secrets.token_hex(24))"
    if (!$password) { throw "Install Python 3.12 with the py launcher first." }
    (Get-Content .env.example -Raw).Replace("replace-with-a-unique-local-password", $password) | Set-Content -Encoding ascii .env
}
docker compose up -d --wait
```

**2. Start the API.** Leave this terminal running.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".\backend[test]"
Push-Location backend
..\.venv\Scripts\python.exe -m alembic upgrade head
Pop-Location
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

**3. Start the web app** in a second PowerShell window from the project folder.

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open [SaidTwice](http://127.0.0.1:5173/) and check [API health](http://127.0.0.1:8000/health). If you change the API port, set `SAIDTWICE_DEV_API_PORT` to the same number in `frontend/.env.development.local` and restart Vite.

**4. Try a lesson.** Choose **English**, **English + 中文** or **中文** in **Settings → Language**. Follow the [sample course walkthrough](../README.md#build-your-first-map) to save a concept with a citation. The [English notes](survey-lesson.txt) and [Chinese notes](survey-lesson-zh.txt) cover the same two fictional research methods lessons on selection bias. The illustrative rubric and grading comment in the README are separate from these notes.

On later starts, start Docker, run `docker compose up -d --wait`, then start the API and web app using the last command from each terminal above. Run just one API process. It also handles background sync.

## Generate a map

1. Install Codex CLI or Claude Code and sign in on the machine running the API. Make the CLI available on the API process’s PATH.
2. Set `STUDY_CLI_ENABLED=true` in the root `.env`, restart the API and check **Settings → Local AI tools**. A detected CLI still needs a working account.
3. If you haven’t already, [create the sample course and upload the notes](../README.md#build-your-first-map). For a fresh generated map, you can skip the manual concept step.
4. Open **Knowledge → Generate map**. Select the copy of the lesson notes you uploaded and choose a provider. Choose **Generate preview** and review the disclosure before confirming the request.
5. Compare the preview with the original notes. Look for how the map connects the two class discussions about who the library survey missed. The professor explicitly mentions calculating a proportion on the exam. Selection bias is a teaching priority, with no explicit exam instruction. Use **Add to Knowledge** to keep the map. Suggested concepts and exercises vary.

**After a real class**, review the recap in **Live Classroom**. Choose highlights, then **Save as map source → Open Knowledge**. Only select **Include full transcript in local materials** if you have permission. Review the source selection again before sending anything.

## Connect Canvas

Canvas is optional. Keep credentials in the backend’s root `.env` file.

1. Set `CANVAS_BASE_URL` to your school’s HTTPS origin and `CANVAS_TOKEN` to your token. Restart the API.
2. Open **Settings → Test read-only connection**. Choose a course, preview its modules, add it and select **Sync sources**.
3. For recurring checks, authorize read-only auto-sync in **Settings** and choose a policy for each course. **By term** also checks daily for 30 days before and after the term. The worker runs while the API is running.
4. Enable **Personal records** separately for any course where you want to import released submissions, grades and feedback. New courses start with this off. Hidden quiz reviews, external tools and unavailable files can limit what is visible.

Manual and automatic sync revisit earlier materials. Full verification re-fetches supported originals even if their timestamps and sizes match. If the grader changes a visible score or clears a comment, a later successful check can store a new revision. Changes made and reversed between checks may go unseen. Disabling sync leaves previously saved records on this machine.

For assignment materials, **Find references** can gather instructions, related readings and available rubric criteria in a ZIP. Open `Start here.html` inside the extracted folder. Write in your own editor and submit in Canvas.

## Privacy and AI

The local workspace uses PostgreSQL and `data/`. Protect both, along with `.env`. Authorizing Canvas sync never starts AI analysis. Confirm that you can share the selected material under the rules for your course.

AI is off in [the example configuration](../.env.example). A locally installed CLI can send information to OpenAI or Anthropic and consume account quota. Restart the API after changing settings.

| Setting | What it enables |
| --- | --- |
| `STUDY_CLI_ENABLED` | Maps, class preparation, discussion and recaps, Office Hours, Professor Insights, optional Practice variants, mock exams and Student Model reviews. |
| `CODEX_REFERENCES_ENABLED` | Assignment reference search through Codex CLI signed in with ChatGPT. |
| `CLOUD_LLM_ENABLED` | Broader AI features such as category suggestions. The two flags above inherit this value only when omitted. |

**What can leave the device**

- **Knowledge and Live Classroom.** Map requests include selected saved class transcripts in full, excerpts from other documents and available Canvas criteria. Select fewer classes if a request is too large. Discussion requests can include screenshots. Recaps use the available transcript and selected screenshot text. Audio and original images stay out of the recap request.
- **Professor Insights.** A separate course analysis uses the selected materials and can reuse classroom evidence from accepted maps when the source versions match. You can open the evidence behind a claim and check how it was interpreted.
- **Practice and Exam Prep.** Ordinary lesson checks run locally. Requesting new variants sends selected concept material. Mock generation can include selected course excerpts, linked concepts, a professor analysis, exam settings, previous mock prompts and a missed criterion. It excludes Canvas submissions and recordings. Grading written work can send your mock responses and grading criteria.
- **Student Model.** Preview the selected evidence locally before authorizing a review. It can include task text, answers, grades, text feedback, readable text from your submitted PDFs, course expectations and map connections. Inspect the preview for identifying details. Handwriting and feedback attachments are outside the review. Estimates describe the work you selected.

Office Hours, course-level Professor Insights, Practice refills, AI mock generation and grading, and Student Model use Codex CLI with ChatGPT. Maps also support Claude Code. Review the provider and the requested data each time.

## Optional local captions

Get permission before transcribing. The local API transcribes microphone audio. Speaker labels are estimates. From the repository root, install the transcription dependencies and download the speaker model. The first transcription may also download the configured Whisper model.

```powershell
.\.venv\Scripts\python.exe -m pip install -e ".\backend[asr-feasibility]"
.\.venv\Scripts\python.exe qa\download_speaker_model.py
```

Restart the API after installation. The speaker model lives in `data/models/`.

## Office Hours

Open **Office Hours** in the course sidebar. Ask in your own words or select a passage in **Find a source**. Highlight a sentence in an answer or focus a paragraph and press **Alt + Enter** to prepare a follow-up. **Sources & learning notes** shows the evidence used and the tutor’s working understanding of the question. Correct it if needed. **Check my retelling** prepares a draft for you to complete.

Local retrieval needs Node.js on the API process’s PATH. Answer generation uses the Windows Codex CLI signed in with ChatGPT. Sending a question authorizes one OpenAI request with that question, any selection, topic context, up to 10 current excerpts and four concept names. Previously supplied excerpts can be referenced by ID in the same temporary conversation. The model can make attribution errors even when an ID is valid. Use the links by each claim to inspect the source.

Completed conversations and retrieved text stay in browser session storage, separated by course. Reloading restores up to eight chats per course and 32 completed turns per chat. After a reload, the first and up to four latest exchanges of the current topic can supply context. Use **History → Clear course chats** to remove the saved conversations in that tab. Learning notes never update mastery. See [implementation and limits](ARCHITECTURE.md#office-hours).

## Development

[Architecture](ARCHITECTURE.md) · [React and TypeScript frontend](../frontend/src/) · [Design tokens](../frontend/src/shared/ui/design/README.md) · [FastAPI backend](../backend/app/) · [Alembic migrations](../backend/alembic/versions/) · [Browser checks](../qa/)

Run from the repository root with PostgreSQL running. **Use an isolated `saidtwice_test` database.** The tests clear tables in `TEST_DATABASE_URL`. Never point it at your course database.

```powershell
.\.venv\Scripts\python.exe backend\scripts\init_test_db.py
Push-Location backend
..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
Push-Location frontend
npm run build
Pop-Location
```
