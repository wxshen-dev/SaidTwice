<h1 align="center">
  <img src="assets/readme/saidtwice.svg" width="305" alt="SaidTwice">
</h1>

<p align="center">
  A local AI study workspace for students.<br>Connect your professor’s feedback to the lectures and readings behind it.
</p>

<p align="center">
  <a href="#run-locally"><strong>Setup</strong></a> &nbsp;&nbsp; <a href="#features">Features</a> &nbsp;&nbsp; <a href="#build-your-first-map">Sample</a> &nbsp;&nbsp; <a href="#privacy-and-ai">Privacy</a> &nbsp;&nbsp; <a href="README.zh-CN.md">中文</a>
</p>

[![A research methods Knowledge Map connects study design, sampling, analysis and conclusions. Sample proportion is marked for the exam, while selection bias is a classroom emphasis.](assets/readme/knowledge-map.svg)](assets/readme/knowledge-map.svg)

<p align="center">
  <em>Knowledge Map for a research methods class. All previews use fictional courses and sample content. Click any image to enlarge.</em>
</p>

## How a course comes together

You ran a survey at the library entrance. Your professor circled “all students” in your report. Open *selection bias* on the map and you can find the moment in class when they asked, “Who did the survey miss?”

The assigned reading helps explain the concept. The same discussion, read alongside the rubric, tells you how far your explanation needs to go. Add your answer and the professor’s comments to see what you still need to practice.

[![Course materials inform the Knowledge Map and Professor Model. The Student Model compares course expectations with the work and feedback you select, helping you decide what to practice next.](assets/readme/study-loop.svg)](assets/readme/study-loop.svg)

## Features

### Course materials

The assignment is in Canvas, the rubric is in an attachment, and the paper you need is buried in a reading list from three weeks ago.

Open the assignment in **Materials** and choose **Find references**. SaidTwice uses the prompt to look across the course. Review the suggested sources and download the available originals, instructions and rubric in one ZIP. Write in your usual editor and submit in Canvas.

You can upload files directly or connect Canvas for read-only sync. Turn on sync by term to pick up changes to earlier materials. **Courses** finds instructors and meeting times in the materials.

**Today** opens on the next seven days across all your courses. Switch to a day, month or term to change the view. If a class title is shortened, open the entry and choose **Show full name** to see the original.

[![A week in Today with three courses. The library survey reflection is due the evening after the research methods class.](assets/readme/today.svg)](assets/readme/today.svg)

### Live Classroom

Prepare a brief from the week’s readings and slides. With permission, turn on local captions during class. If your course allows AI discussion support, you can ask about a slide with the recent conversation as context.

After class, open a highlight in the recap to see where it came up in the transcript. Save selected highlights or, with permission, the full transcript. You can now choose that class as a source for your map.

### Knowledge Map

In this [fictional research methods class](docs/survey-lesson.txt), the professor uses a campus survey to teach **selection bias**. The goal is to look at a percentage and ask whose views it represents.

The library is considering longer hours and wants to hear from the entire student body. Students ask 100 people at the entrance. Eighty say yes. One student writes, “80% of all students want longer hours.”

> “The math is right. Who did the survey miss?”

The following week, someone proposes asking 1,000 people at the same entrance. The professor asks the same question.

Students who never use the library still have no chance to respond. If regular visitors are more likely to want longer hours, the survey could overstate support across campus. **The 80% describes the people who answered.**

[![A classroom question and a reading note connect to selection bias. A sample rubric asks whose views the survey represents. The grader points out that only library visitors could respond.](assets/readme/selection-bias.svg)](assets/readme/selection-bias.svg)

*The notes on the left come from the sample course. The rubric and feedback on the right are fictional extensions.*

Select both lessons in **Knowledge** and generate a map preview. Follow the connections around *Selection bias* back to the two exchanges. The location shaped who could take part, which in turn limits what the survey can tell you.

Use **Course map** for the whole course or pick a date to revisit one class. If you see **4-week review** beside **Course map**, it opens a saved overview. The number counts distinct calendar weeks with saved lesson reviews. A class can have a date tab from linked materials alone, so you may see more dates than weeks reviewed.

### Professor Model

Would naming the bias earn full credit? Under the example rubric, you’d also need to identify who was left out and explain how that could affect the result.

When you save a generated map, SaidTwice keeps the questions, explanations and corrections from each class. Select those lessons in **Knowledge → Professor Insights**. The Professor Model compares the classroom evidence with assignments, rubrics and past papers to work out how much you need to show in your answers.

In the sample course, the professor explicitly says to expect a sample proportion calculation on the exam. The repeated question suggests that selection bias matters. Whether it will be on the exam remains open. You can check the original wording behind each conclusion.

### Office Hours

Ask “Why wouldn’t another 900 responses at the same entrance be enough?” Office Hours looks up relevant passages from the course and links back to the example.

Highlight *weighting* in the reading and ask “Can giving some answers more weight tell us what nonvisitors think?” When you’re ready, choose **Check my retelling** and try explaining the idea in your own words.

[![Office Hours links to the library survey passage and separates the classroom discussion from the AI explanation and example.](assets/readme/office-hours.svg)](assets/readme/office-hours.svg)

### Practice

Each lesson has short questions drawn from its concepts. Check a definition or match two similar terms to their meanings. A topic you keep asking about in Office Hours can move up the queue. Only submitted answers count toward practice progress.

If you miss a question, review the explanation, try a variation and revisit it the next day.

[![Practice asks which students a survey at the library entrance would miss. A side panel shows progress for two lessons.](assets/readme/practice.svg)](assets/readme/practice.svg)

### Exam Prep

Choose a midterm or final and check its instructions. Exam Prep draws on the Knowledge Map, Professor Model and selected past papers to generate a fresh mock for that exam. You can pause and resume.

After submission, review the AI feedback for each question and see where you lost points. Generate a new problem for one missed skill or sit another full mock.

### Student Model

In **Knowledge → Student Model**, select practice attempts, returned assignments or graded exams. You can include mocks and retests too. The report compares what the course expects with what your work shows. Skills the selected work doesn’t cover stay unassessed.

Imagine your professor circled “all students” in your report. Even with a high score, that correction stays visible alongside your answer. A retest lets you check whether you can spot the same issue in a different setting.

> The university wants to know how satisfied students are with the campus gym. Staff survey 1,000 people at the gym entrance. Can those responses represent the whole campus? How would you change the survey?

<details>
<summary>Compare your reasoning</summary>

Students who never visit the gym had no chance to respond. Some might stay away because of limited equipment or inconvenient hours, so the survey would miss their concerns. You could draw a random sample from the enrollment list, ask about use and reasons for staying away, then check who actually responds.

</details>

## Run locally

On Windows, you’ll need Python 3.12, Node.js 22.12+ and Docker Compose for PostgreSQL.

```powershell
git clone https://github.com/wxshen-dev/SaidTwice.git
Set-Location SaidTwice
```

Follow the [setup guide](docs/SETUP.md#run-locally) to start the database, API and web app. Switch between English, Chinese and bilingual study text in **Settings → Language**.

### Build your first map

Try two fictional lessons without Canvas, a microphone or an AI account.

1. Open **Courses → Add course → Create manually** and name your course *Research Methods*.
2. In **Materials → Upload files**, select [docs/survey-lesson.txt](docs/survey-lesson.txt).
3. Choose **Knowledge → Add concept**. Name it *Selection bias*. Explain why surveying more people at the same door still misses a group. Select the passage about nonvisitors and click **Save concept**.

You now have a concept you can trace back to the class. To build a larger map, [preview an AI-generated map](docs/SETUP.md#generate-a-map) before saving it.

## Privacy and AI

- Files and records stay on your computer by default. Read-only Canvas sync can run by term and revisit older materials for edits. Your submissions, grades and feedback require separate permission for each course.
- AI is off by default. An approved request can send selected content to OpenAI or Anthropic through a local command-line tool and use your account quota. [Check what each feature shares](docs/SETUP.md#privacy-and-ai).
- Syncing a course never starts an AI review. You choose which records to include and when to update either report.
- Follow course rules for recording and AI use, and submit your own work in Canvas. Mock scores are practice feedback. They never change your grades.

## Development

- [Architecture](docs/ARCHITECTURE.md) explains how features share course data.
- [Professor Model design](docs/PROFESSOR_MODEL.md) describes how classroom evidence survives a map update.
- [Notebook design system](frontend/src/shared/ui/design/README.md) covers the shared interface and artwork.
- [Development setup](docs/SETUP.md#development) includes the isolated test database and test commands.

## License

SaidTwice is licensed under the [GNU Affero General Public License, version 3 or any later version](LICENSE) (`AGPL-3.0-or-later`).
