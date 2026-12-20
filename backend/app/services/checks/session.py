"""One lesson's local queue. Only submitted choices count as learning evidence."""

from datetime import timedelta
from random import Random
from uuid import uuid4

from app.core.errors import UseCaseError

from .questions import bi

MAX_ROUND = 16
DAILY_SECONDS = 30 * 60


def pending(lesson, today):
    state = lesson.state
    return [
        q
        for q in lesson.main
        if q["id"] not in state.get("done", [])
        and state.get("skipped", {}).get(q["id"]) != today
    ]


def due(state, today):
    return [
        root
        for root, gap in state.get("gaps", {}).items()
        if gap["due"] <= today and state.get("skipped", {}).get(root) != today
    ]


def start(lesson, action, today):
    state = lesson.state
    state.setdefault("form", [q["id"] for q in lesson.main])
    queue = [
        {"root": root, "mode": "review", "alt": state["gaps"][root].get("alt")}
        for root in due(state, today)[:3]
    ]
    main = pending(lesson, today)

    def priority(q):
        return action.first in q["targets"], max(
            action.interests.get(i, 0) for i in q["targets"]
        )

    main.sort(key=priority, reverse=True)
    # Repeated questions are interest, never evidence of a mistake.
    for node, count in sorted(action.interests.items(), key=lambda pair: -pair[1]):
        if count < 2 or count <= state.get("interest", {}).get(str(node), 0):
            continue
        if any(node in q["targets"] for q in main):
            continue
        candidate = next(
            (q for q in lesson.spare if q["node"] == node and q["kind"] == "choice"),
            None,
        )
        if candidate and candidate["id"] not in state.get("gaps", {}):
            queue.append({"root": candidate["id"], "mode": "interest", "count": count})
            break
    queue.extend({"root": q["id"], "mode": "main"} for q in main)
    if not queue:
        raise UseCaseError("conflict", "No check is due.")
    state["run"] = {
        "day": today,
        "seed": uuid4().hex,
        "queue": queue[:MAX_ROUND],
        "pos": 0,
        "extras": 0,
        "help": False,
    }


def current(state, today):
    run = state.get("run")
    if run and run["day"] == today and run["pos"] < len(run["queue"]):
        return run


def question(lesson, task):
    items = lesson.questions
    if task.get("alt"):
        return items[task["alt"]]
    q = items[task.get("origin", task["root"])]
    if task["mode"] == "repair":
        first = q["options"][task["index"]]
        options = [first] + [o for o in q["options"] if o is not first]
        label = first["term"]
        text = bi(
            f"Which clue goes with “{label['en']}”?", f"哪条线索对应“{label['zh']}”？"
        )
        target = first.get("target", q["node"]) if len(q["targets"]) > 1 else q["node"]
        return dict(
            q,
            kind="choice",
            node=target,
            targets=[target],
            question=text,
            options=[{"term": o["meaning"], "meaning": o["term"]} for o in options],
            feedback=first["meaning"],
        )
    if task["mode"] == "review":
        # A group retest must cover all its original targets.
        fresh = next(
            (
                v
                for v in lesson.spare
                if v["targets"] == q["targets"]
                and v["level"] == q["level"]
                and v["id"] != q["id"]
            ),
            None,
        )
        if fresh:
            task["alt"] = fresh["id"]
            return fresh
        if q["kind"] == "choice":
            return dict(
                q,
                kind="match",
                question=bi("Match each term with its clue.", "把选项与对应线索配对。"),
            )
    return q


def layout(run, q):
    """Only displayed positions travel to and from the browser."""
    if q["kind"] == "tf":
        return [1, 0], []
    rng = Random(run["seed"] + q["id"] + str(run["pos"]))
    left = list(range(len(q["options"])))
    rng.shuffle(left)
    right = []
    if q["kind"] == "match":
        right = left.copy()
        rng.shuffle(right)
        if left == right:
            right = right[1:] + right[:1]
    return left, right


def grade(q, run, answer):
    left, right = layout(run, q)
    if q["kind"] == "match":
        correct = [right.index(i) for i in left]
        if answer is not None and (
            not isinstance(answer, list) or sorted(answer) != sorted(left)
        ):
            raise UseCaseError("invalid", "Match each clue once.")
        errors = [
            i
            for pos, i in enumerate(left)
            if answer is None or answer[pos] != correct[pos]
        ]
        ok = not errors
        index = errors[0] if errors else 0
    else:
        correct = left.index(int(q["truth"]) if q["kind"] == "tf" else 0)
        if answer is not None and (
            not isinstance(answer, int) or answer not in range(len(left))
        ):
            raise UseCaseError("invalid", "Choose a displayed option.")
        ok = answer == correct
        index = left[answer] if answer is not None else 0
        errors = [] if ok else [0]
    tested = {str(i): pos not in errors for pos, i in enumerate(q["targets"])}
    if len(tested) == 1:
        tested[str(q["node"])] = ok
    feedback = {
        "answer": answer,
        "correct": correct,
        "ok": ok,
        "help": run["help"],
        "clue": q["feedback"],
        "tested": tested,
    }
    if q["kind"] == "choice":
        if not ok and answer is not None:
            feedback["chosen"] = q["options"][index]["meaning"]
        feedback["meaning"] = q["options"][0]["meaning"]
    return feedback, index


def follow_up(lesson, run, task, q, index, feedback):
    if task["mode"] not in ("main", "interest") or q["kind"] == "tf":
        return
    queue = run["queue"]
    pos = run["pos"] + 1
    if q["kind"] == "choice" and feedback["answer"] is not None:
        confused = q["options"][index].get("target")
        for j in range(pos, len(queue)):
            other = question(lesson, queue[j])
            if (
                queue[j]["mode"] == "main"
                and other["node"] == confused
                and other["level"] == q["level"]
                and any(o.get("target") == q["node"] for o in other["options"])
            ):
                queue.insert(pos, dict(queue.pop(j), bridge=task["root"]))
                feedback["next"] = "promoted"
                return
    if run["extras"] < 2 and len(queue) < MAX_ROUND:
        queue.insert(
            pos,
            {"root": task["root"], "mode": "repair", "index": index, "origin": q["id"]},
        )
        run["extras"] += 1
        feedback["next"] = "repair"


def outcome(mode, correct, unsure, helped):
    if unsure:
        return "unsure"
    if not correct:
        return "retry"
    if helped:
        return "help"
    return {"repair": "corrected", "review": "reviewed"}.get(mode, "once")


def record(lesson, run, task, q, answer, day):
    state = lesson.state
    root = task["root"]
    mode = task["mode"]
    feedback, index = grade(q, run, answer)
    if mode == "main":
        state.setdefault("done", []).append(root)
    if mode == "interest":
        state.setdefault("interest", {})[str(q["node"])] = task["count"]
    gaps = state.setdefault("gaps", {})
    outcomes = state.setdefault("levels", {})
    affected = []
    for node, ok in feedback["tested"].items():
        if not ok or run["help"]:
            affected.append(node)
        status = outcome(mode, ok, answer is None, run["help"])
        outcomes.setdefault(node, {})[q["level"]] = status

    if affected:
        if mode != "repair":
            gaps[root] = {
                "alt": task.get("alt") if mode == "main" else None,
                "nodes": affected,
                "level": q["level"],
                "due": (day + timedelta(days=1)).isoformat(),
            }
        if not feedback["ok"]:
            follow_up(lesson, run, task, q, index, feedback)
    elif mode == "review":
        gaps.pop(root)
    elif "bridge" in task:
        gap = gaps[task["bridge"]]
        for node in gap["nodes"]:
            outcomes[node][gap["level"]] = "corrected"
        feedback["corrected"] = gap["nodes"]
    run["feedback"] = feedback
    state.setdefault("log", []).append(
        {
            "day": day.isoformat(),
            "mode": mode,
            "id": q["id"],
            "answer": answer,
            "layout": layout(run, q),
            "tested": feedback["tested"],
            "level": q["level"],
            "help": run["help"],
        }
    )


def apply(lesson, action, day):
    today = day.isoformat()
    state = lesson.state
    run = current(state, today)
    if state.get("day") != today:
        state.update(day=today, seconds=0)
    if run:
        state["seconds"] = min(DAILY_SECONDS, state["seconds"] + action.seconds)
    if state["seconds"] >= DAILY_SECONDS:
        state.pop("run", None)
        return
    if action.action == "start":
        if not run:
            start(lesson, action, today)
        return
    if not run:
        raise UseCaseError("conflict", "Start a new check for today.")
    expected = {"next"} if "feedback" in run else {"answer", "skip"}
    if action.action not in expected | {"pause", "sources"}:
        raise UseCaseError(
            "conflict", "This question is no longer active. Refresh the set."
        )
    task = run["queue"][run["pos"]]
    q = question(lesson, task)
    if action.action == "answer":
        record(lesson, run, task, q, action.answer, day)
    elif action.action == "sources":
        if "feedback" not in run:
            run["help"] = True
    elif action.action in ("skip", "next"):
        run["help"] = False
        run.pop("feedback", None)
        if action.action == "skip":
            alternate = next(
                (
                    v
                    for v in lesson.spare
                    if v["targets"] == q["targets"] and v["id"] != q["id"]
                ),
                None,
            )
            if task["mode"] == "main" and "alt" not in task and alternate:
                task.pop("bridge", None)
                task["alt"] = alternate["id"]
                return
            state.setdefault("skipped", {})[task["root"]] = today
        run["pos"] += 1
