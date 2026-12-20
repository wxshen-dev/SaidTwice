![SaidTwice — Said once? Take notes. Said twice? Highlight it. Said three times? See you on the exam.](docs/saidtwice.png)

<h1 align="center">Your professor said it twice. We took the hint.</h1>

<p align="center">
  <strong>SaidTwice</strong> turns lecture transcripts, readings, and Canvas rubrics into an interactive study map.<br>
  See what your professor kept coming back to, check the original quote, and try a new question.
</p>

<p align="center">
  <a href="#try-the-question"><strong>Try a question</strong></a> ·
  <a href="#run-locally">Quick start</a> ·
  <a href="#build-your-first-map">Sample lesson</a> ·
  <a href="#privacy-and-ai">Privacy</a> ·
  <a href="#development">Development</a>
</p>

## Try the question

> **Oct 5** · At the library entrance, 80 of 100 students say they want longer hours. Your professor asks, “The math is right. Who did the survey miss?”<br>
> **Oct 12** · Someone suggests asking 1,000 students at the same door. Your professor asks again, “Who did the survey miss?”

You wrote down **80%**. Your professor asked **who was missing**. Twice.

Now the campus gym surveys 1,000 people at the entrance. **Can the gym speak for the whole campus?**

<details>
<summary><strong>Check your answer</strong></summary>

No. Students who never go to the gym had no chance to respond. They might have very different opinions about the gym. Asking more people at the same door leaves the same group out.

That’s **selection bias**. A better starting point would be a random sample from the student directory. You’d still want to check who actually responds.

</details>

[![Two-week Knowledge map with Selection bias open. A green pin marks the class focus, a gold pin marks Sample proportion as an exam cue, and the notebook shows a gym survey exercise.](docs/selection-bias.png)](docs/selection-bias.png)

*In this fictional course, follow the links from **Selection bias** to see which conclusions the survey supports. [Read the sample notes](docs/survey-lesson.txt) or [open the full-size screenshot](docs/selection-bias.png).*

## What should I study first?

Start with two questions. **What did the professor say would be on the exam? What did they keep asking you to explain?** In the [sample notes](docs/survey-lesson.txt), those questions lead to different topics.

| On the map | What you can check in the notes |
| --- | --- |
| **Exam cue** · Sample proportion | “On the exam, be ready to calculate a sample proportion.” Can you explain why the denominator is 100? |
| **Core concept** · Selection bias | The same question came up twice. Can you spot the problem when the library becomes a gym? |
| **Supporting idea** · Weighting | The reading mentions it briefly. Can you weight a group that gave zero responses? |

An **exam cue** needs an explicit exam mention. A follow-up question, a discussion, or feedback on an assignment can reveal a **core concept** even if the word “exam” never comes up. Open **Sources** to check the passage before choosing topics in **Exam Prep**. Only your instructor can confirm the exam scope.

**Priority and difficulty are separate.** Weighting gets one line in the reading. Double the weight of all 100 responses and you still have no answers from nonvisitors. A difficult supporting idea can get a worked example and a **Try it** question without becoming an exam cue.

## From the first lecture to finals

| When you’re thinking… | Open… |
| --- | --- |
| “Where’s the rubric for Friday?” | **Materials** to see this week’s work. **Find references** gathers related readings, instructions, and available grading criteria into a ZIP with a `Start here.html` index. |
| “What's coming up across my courses?” | **Today** starts with the next seven days including today. Use **All courses** next to the date to filter the schedule without changing your workspace course. Switch to Day, Month or Term, choose a date or week, or open an event for the full title and source. |
| “Which class is meeting today?” | **Live Classroom → This week** to pick a meeting in the current course, check its materials, or open Canvas. You can follow along with **No microphone**. |
| “What did we cover on Monday?” | **Knowledge** to open a class by date. Monday and Wednesday keep separate tabs when both have mapped concepts. Switch to the course map for the bigger picture when available. |
| “I lost the connection between these two steps.” | **Office Hours** to ask about a sentence, compare it with the original source and try explaining it yourself. |
| “Did he say this would be on the exam?” | **Office Hours → Course evidence** to check the evidence behind a suggested priority. |
| “Do I remember this class?” | **Practice** for short definitions and distinctions, immediate feedback and next-day review. |
| “I know the definition. Can I use it?” | **Exam Prep → Application practice** for course routes and longer, self-reviewed answers. |
| “I’ve got 45 minutes.” | **Exam Prep** to set a time budget, choose topics, and build a review plan. Add the exam rules to start a self-reviewed mock exam. |

Choose English, 中文, or both in **Settings → Language**. Your original materials stay intact.

## Run locally

You’ll need **Python 3.12**, **Node.js 22.12+** with npm, and **Docker Compose** for PostgreSQL 16. Clone this repository using **Code → HTTPS** or download the ZIP and extract it. Open Windows PowerShell in the project folder.

**1. Set up PostgreSQL.** This creates a local password on first run and leaves an existing `.env` alone.

```powershell
if (!(Test-Path .env)) {
    $password = py -3.12 -c "import secrets; print(secrets.token_hex(24))"
    if (!$password) { throw "Install Python 3.12 with the py launcher first." }
    (Get-Content .env.example -Raw).Replace("replace-with-a-unique-local-password", $password) | Set-Content -Encoding ascii .env
}
docker compose up -d --wait
```

<details>
<summary>Already have courses from an earlier version?</summary>

Keep your existing folder, `.env`, and `data/`. The original database credentials and volume still work. If you rename the folder, set `COMPOSE_PROJECT_NAME` in `.env` to the previous Compose project name before starting Docker. Otherwise Compose may start an empty volume. Run `docker compose ls -a` to check the project name. Keep the existing volume.

For development, change only the database name at the end of `TEST_DATABASE_URL` to `saidtwice_test` before running the test setup. Leave `DATABASE_URL` unchanged.

</details>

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
cd frontend
npm ci
npm run dev
```

Open [SaidTwice](http://127.0.0.1:5173/) and check [API health](http://127.0.0.1:8000/health). If you change the API port, set `SAIDTWICE_DEV_API_PORT` to the same number in `frontend/.env.development.local` and restart Vite.

## Build your first map

1. **Try the sample without Canvas.** Choose **Courses → Add manual course**, then **Materials → Upload files**. Select [survey-lesson.txt](docs/survey-lesson.txt) from the `docs` folder. Browsing your materials works without AI.
2. **Enable AI for map generation.** Sign in to Codex CLI or Claude Code on this computer. Set `STUDY_CLI_ENABLED=true` in `.env`, restart the API, and check **Settings → Local AI tools**.
3. **Generate a preview.** In **Knowledge → Generate map**, select the notes and provider, review what will be sent, then choose **Generate preview**. Check the suggestions before choosing **Add to Knowledge**.
4. **Look for the repeated question.** Open the concept about selection bias and check **Sources**. Can you find both mentions? The sample is one text file. Generated concepts and practice questions will vary.

**After a real class**, review the recap in **Live Classroom**, select the highlights you want, and choose **Save as map source → Open Knowledge**. If you have permission and want the model to consider the full discussion, select **Include full transcript in local materials** before saving. You can review the sources again before generating the map.

**Bringing your own course?** Set `CANVAS_BASE_URL` to your school’s HTTPS origin and `CANVAS_TOKEN` to your token in `.env`. Restart the API, open **Settings → Test read-only connection**, preview the course, add it, and choose **Sync sources**.

## Privacy and AI

SaidTwice runs on one computer for one student. Canvas access is read-only. Submit work in Canvas. SaidTwice stores course data in local PostgreSQL and original files under `data/`. Keep your `.env` private.

**AI is optional and off by default.** The AI tools run through a local CLI. An approved request can send course content to OpenAI or Anthropic and consume account quota. Check the request and your course rules before sharing anything.

- `STUDY_CLI_ENABLED=true` enables Office Hours, optional Practice refills, maps, schedule previews, class briefs, discussion support, and recaps.
- `CODEX_REFERENCES_ENABLED=true` enables assignment reference search through Codex CLI signed in with ChatGPT.
- `CLOUD_LLM_ENABLED=true` enables broader features such as category suggestions. The two settings above inherit this value when omitted.

**Classroom audio.** Get permission before transcribing. The local API transcribes microphone audio. Speaker labels are estimates. Discussion requests can include screenshots. Recaps use the full available transcript and selected screenshot text, with no audio or original images. If a recap exceeds the request limit, use a shorter session or select fewer slides.

**Map coverage.** The model receives selected saved classroom transcripts in full, excerpts from other documents, and available Canvas grading criteria. If the transcripts exceed the request limit, select fewer classes. Check sources before relying on a generated explanation.

### Optional local captions

From the repository root, install the transcription dependencies and download the speaker model. The first transcription may also download the configured Whisper model.

```powershell
.\.venv\Scripts\python.exe -m pip install -e ".\backend[asr-feasibility]"
.\.venv\Scripts\python.exe qa\download_speaker_model.py
```

Restart the API after installation. The speaker model lives in `data/models/`.

## Office Hours

Open **Office Hours** in the course sidebar. Ask in your own words or select a passage in **Find a source**. Highlight a sentence in an answer or focus a paragraph and press **Alt + Enter** to prepare a follow-up. **Sources & learning notes** shows the evidence used and the tutor’s working understanding of the question. Correct it if needed. **Check my retelling** prepares a draft for you to complete.

Local retrieval needs Node.js on the API process’s PATH. Answer generation uses the Windows Codex CLI signed in with ChatGPT. Sending a question authorizes one OpenAI request with that question, any selection, topic context, up to 10 current excerpts and four concept names. Previously supplied excerpts can be referenced by ID in the same temporary conversation. The model can make attribution errors even when an ID is valid. Use the links by each claim to inspect the source.

Completed conversations and retrieved text stay in browser session storage, separated by course. Reloading restores up to eight chats per course and 32 completed turns per chat. After a reload, the first and up to four latest exchanges of the current topic can supply context. Use **History → Clear course chats** to remove the saved conversations in that tab. Learning notes never update mastery. See [implementation and limits](docs/ARCHITECTURE.md#office-hours).

## Development

[Architecture](docs/ARCHITECTURE.md) · [React and TypeScript frontend](frontend/src/) · [Design tokens](frontend/src/shared/ui/design/README.md) · [FastAPI backend](backend/app/) · [Alembic migrations](backend/alembic/versions/) · [Browser checks](qa/)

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

## What did your professor say twice?

If you’ve got a good example, open an issue with a fictional version of the two moments and the practice question you wish you’d had. Leave out names, recordings, and private course material.
