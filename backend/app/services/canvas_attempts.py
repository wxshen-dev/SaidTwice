"""Project only released student evidence. Do not store Canvas URLs, access tokens or answer keys."""

import re

from app.integrations.canvas_client import CanvasError


def fields(row, keys):
    return {key: row[key] for key in keys.split() if key in row}


def _question(q, answer):
    item = fields(q, "id position question_type question_text points_possible")
    for name, keys in (("answers", "id text html left right"), ("matches", "match_id text")):
        if q.get(name):
            item[name] = [fields(option, keys) for option in q[name]]
    if answer is not None:
        item["response"] = fields(answer, "text answer_id points more_comments correct")
        # Canvas uses separate answer_<option> keys for matching, blanks and multiple responses.
        item["response"].update({k: v for k, v in answer.items() if re.fullmatch(r"answer_[\w-]+", k)})
    return item


def quiz_attempts(canvas, course, quiz, submission, attempts):
    """Pair the questions actually presented on each attempt with this student's own responses."""
    qid = quiz["id"]
    if (
        quiz.get("assignment_id") != submission["assignment_id"]
        or quiz.get("locked_for_user")
        or quiz.get("one_time_results")
        or "hide_results" not in quiz
        or quiz["hide_results"] not in (None, "until_after_last_attempt")
    ):
        return False
    path = f"/api/v1/courses/{course}/quizzes/{qid}"
    mine = canvas.get(path + "/submission")
    rows = mine.get("quiz_submissions") if isinstance(mine, dict) else None
    if not rows or len(rows) != 1:
        return False
    current = rows[0]
    if (
        current.get("quiz_id") != qid
        or current.get("submission_id") != submission["id"]
        or current.get("user_id") != submission["user_id"]
        or current.get("attempt") != submission["attempt"]
        or current.get("workflow_state") not in ("complete", "graded")
        or not current.get("finished_at")
        or current.get("results_visible") is False
        or not isinstance(current.get("id"), int)
    ):
        return False
    if quiz.get("hide_results") and current.get("attempts_left") != 0:
        return False
    complete = True
    for history in submission["submission_history"]:
        number = history.get("attempt")
        data = history.get("submission_data")
        if not data or not isinstance(number, int) or not 1 <= number <= current["attempt"]:
            complete = False
            continue
        rows = list(
            canvas.pages(
                path + "/questions",
                quiz_submission_id=current["id"],
                quiz_submission_attempt=number,
                per_page=100,
            )
        )
        responses = {a["question_id"]: a for a in data if isinstance(a.get("question_id"), int)}
        ids = {q.get("id") for q in rows}
        if (
            not rows
            or len(ids) != len(rows)
            or None in ids
            or not responses.keys() <= ids
            or len(responses) != len(data)
            or any(q.get("quiz_id") != qid for q in rows)
        ):
            raise CanvasError(None, "Incomplete Canvas question list")
        attempt = attempts[number]
        attempt["quiz_submission_id"] = current["id"]
        attempt["questions"] = [_question(q, responses.get(q["id"])) for q in rows]
        if number == current["attempt"]:
            attempt.update(
                fields(current, "quiz_version time_spent finished_at fudge_points kept_score score")
            )
        # Text-only headers need no response. Do not infer per-part scores or official solutions.
        for q in attempt["questions"]:
            if q.get("question_type") == "text_only_question":
                continue
            answer = q.get("response", {})
            if answer.get("points") is None or "question_text" not in q:
                complete = False
            if q.get("question_type") == "matching_question":
                right = {str(x.get("match_id")) for x in q.get("matches", [])}
                if (
                    not q.get("answers")
                    or not right
                    or any(
                        str(value) not in right
                        for key, value in answer.items()
                        if key.startswith("answer_") and value
                    )
                ):
                    complete = False
    return complete


def assessment(item, sub, attachments):
    """Keep overall grade, task comments and rubric separate from each individual submission."""
    result = fields(sub, "id attempt posted_at graded_at submitted_at workflow_state score grade excused")
    result.update(fields(item, "quiz_id points_possible"))
    result["comments"] = []
    result["rubric"] = {
        cid: fields(rating, "rating_id points comments")
        for cid, rating in (sub.get("rubric_assessment") or {}).items()
    }
    for comment in sub["submission_comments"]:
        entry = fields(comment, "id attempt created_at edited_at comment")
        author = comment.get("author_id")
        entry["source"] = "other"
        if author == sub["user_id"]:
            entry["source"] = "self"
        elif author and author == sub.get("grader_id"):
            entry["source"] = "grader"
        entry["files"] = attachments(comment)
        result["comments"].append(entry)
    result["comments"].sort(key=lambda c: c.get("id", 0))
    attempts = {}
    for h in sub["submission_history"]:
        if h.get("user_id") != sub["user_id"] or h.get("assignment_id") != item["id"]:
            raise CanvasError(None, "Canvas attempt ownership mismatch")
        number = h.get("attempt")
        if not isinstance(number, int) or number <= 0:
            continue
        if number in attempts:
            raise CanvasError(None, "Duplicate Canvas attempt")
        attempt = fields(h, "attempt submitted_at submission_type grade score")
        if not item.get("quiz_id") and h.get("submission_type") != "online_quiz":
            attempt.update(fields(h, "body"))
        if h.get("submission_type") == "discussion_topic":
            attempt["entries"] = [
                fields(post, "id parent_id created_at updated_at message")
                for post in h.get("discussion_entries") or []
                if post.get("user_id") == sub["user_id"]
            ]
        attempt["files"] = attachments(h)
        if h.get("submission_type") == "online_url" and h.get("url"):
            attempt["url"] = h["url"].split("?", 1)[0]
        attempts[number] = attempt
    result["attempts"] = [attempts[n] for n in sorted(attempts)]
    return result, attempts
