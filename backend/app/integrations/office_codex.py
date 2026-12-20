"""The only inference boundary. One ephemeral, tool-disabled, read-only request."""

from __future__ import annotations

import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from pydantic import ValidationError
from pydantic_core import from_json

from app.contracts.office_hours import Answer, Learning, Paragraph


def note(*tags):
    print("office-hours", *tags, file=sys.stderr, flush=True)


def error_tag(e):
    names = (
        "unsupported",
        "invalid",
        "rate limit",
        "quota",
        "authentication",
        "stream",
        "network",
        "websocket",
        "sandbox",
        "forbidden",
        "unauthorized",
        "timeout",
        "config",
        "effort",
        "schema",
        "experimental",
        "not found",
        "disconnected",
        "overloaded",
        "model",
        "provider",
        "blocked",
        "too many",
        "unexpected",
    )
    return ",".join(word for word in names if word in str(e).lower()) or "other"


class Problem(Exception):
    pass


class Sources(dict):
    def __init__(self):
        super().__init__()
        self.types = {}


def check_kind(p, ids):
    if p.kind in ("example", "method", "limits"):
        p.sources = []
        return
    if not p.sources or any(k not in ids for k in p.sources):
        raise Problem("citation")
    if not isinstance(ids, Sources):
        return
    types = {ids.types[k] for k in p.sources}
    # Mixed evidence is a synthesis. Never label an article as classroom speech or the reverse.
    if p.kind == "class" and types != {"class"}:
        p.kind = "explain"
    if p.kind == "reading" and ("reading" not in types or types - {"reading", "list"}):
        p.kind = "explain"
    if p.kind == "material" and types - {"course", "list"}:
        p.kind = "explain"


def parse(raw, ids):
    try:
        ans = Answer.model_validate_json(raw)
    except (ValueError, ValidationError):
        raise Problem("format") from None
    if (
        not 1 <= len(ans.paragraphs) <= 20
        or not ans.title.strip()
        or len(ans.title) > 150
    ):
        raise Problem("format")
    for p in ans.paragraphs:
        if not p.text.strip() or len(p.text) > 4000 or len(p.heading) > 200:
            raise Problem("format")
        if any(k not in ids for k in p.sources):
            raise Problem("citation")
        check_kind(p, ids)
        p.sources = list(dict.fromkeys(ids[k] for k in p.sources))
    ans.suggestions = list(
        dict.fromkeys(v.strip() for v in ans.suggestions if 0 < len(v.strip()) <= 100)
    )[:3]
    ans.learning = Learning(
        **{k: v.strip()[:180] for k, v in ans.learning.model_dump().items()}
    )
    return ans.model_dump()


def environment():
    return {
        k: v
        for k, v in os.environ.items()
        if k.upper()
        in {
            "SYSTEMROOT",
            "WINDIR",
            "PATH",
            "PATHEXT",
            "TEMP",
            "TMP",
            "USERPROFILE",
            "USERNAME",
            "HOME",
            "HOMEDRIVE",
            "HOMEPATH",
            "LOCALAPPDATA",
            "APPDATA",
            "PROGRAMDATA",
            "PROGRAMFILES",
            "PROGRAMFILES(X86)",
            "COMMONPROGRAMFILES",
            "OS",
            "PROCESSOR_ARCHITECTURE",
            "NUMBER_OF_PROCESSORS",
            "COMSPEC",
            "SYSTEMDRIVE",
            "PUBLIC",
            "ALLUSERSPROFILE",
            "USERDOMAIN",
            "COMPUTERNAME",
            "PSMODULEPATH",
        }
    }


def command(exe):
    return [exe,"app-server","--stdio",*isolated_options()]

def isolated_options(effort="low"):
    args = []
    for f in (
        "shell_tool",
        "unified_exec",
        "shell_snapshot",
        "multi_agent",
        "hooks",
        "plugins",
        "apps",
        "browser_use",
        "computer_use",
        "image_generation",
        "skill_search",
        "sleep_tool",
        "goals",
        "code_mode_host",
        "memories",
    ):
        args += ["--disable", f]
    for val in [
        'web_search="disabled"',
        'approval_policy="never"',
        'sandbox_mode="read-only"',
        'model_provider="openai"',
        f'model_reasoning_effort="{effort}"',
        "project_doc_max_bytes=0",
        'forced_login_method="chatgpt"',
        "mcp_servers={}",
        "skills.bundled.enabled=false",
        "analytics.enabled=false",
        'history.persistence="none"',
        "notify=[]",
        'personality="none"',
    ]:
        args += ["-c", val]
    return args


def draft_parts(raw, ids):
    """Only expose text after its kind and all preceding IDs can be checked."""
    try:
        body = from_json(raw, allow_partial="trailing-strings")
    except ValueError:
        return []
    if not isinstance(body, dict):
        return []
    parts = []
    for chunk in (body.get("paragraphs") or [])[:20]:
        if (
            not isinstance(chunk, dict)
            or not chunk.get("text")
            or not chunk.get("kind")
            or "sources" not in chunk
        ):
            break
        try:
            p = Paragraph.model_validate(chunk)
        except ValidationError:
            break
        if len(p.text) > 4000 or any(k not in ids for k in p.sources):
            raise Problem("citation")
        if p.kind not in ("limits", "example", "method") and not p.sources:
            break
        check_kind(p, ids)
        p.sources = list(dict.fromkeys(ids[k] for k in p.sources))
        parts.append(p.model_dump())
    return parts


def fail_for(err):
    note(
        "upstream",
        error_tag(err),
        err.get("code")
        if isinstance(err, dict) and isinstance(err.get("code"), int)
        else "-",
    )
    msg = str(err).lower()
    if "model_not_found" in msg or (
        "model" in msg and ("not supported" in msg or "invalid model" in msg)
    ):
        raise Problem("model")
    if any(
        w in msg
        for w in ("usage limit", "rate limit", "quota exceeded", "429 too many")
    ):
        raise Problem("limit")
    if any(
        w in msg
        for w in (
            "401 unauthorized",
            "reauthenticate",
            "refresh token",
            "not logged in",
        )
    ):
        raise Problem("login")
    if any(
        w in msg for w in ("failed to connect", "stream disconnected", "network error")
    ):
        raise Problem("offline")
    raise Problem("provider")


# This single-user service serializes live jobs. Reuse ONLY the picker choice
# across verified turns. No process, thread, credentials, prompts or answers.
class Picker:
    def __init__(self):
        self.clear()

    def clear(self):
        self.choice = None
        self.identity = None
        self.until = 0

    def choose(self, account, version, query):
        email = account.get("email")
        key = hash((email, account.get("planType"), version)) if email else None
        if (
            key is not None
            and key == self.identity
            and self.choice
            and time.monotonic() < self.until
        ):
            return self.choice, True
        self.clear()
        choice = query()
        if key is not None:
            self.identity = key
            self.choice = choice
            self.until = time.monotonic() + 600
        return choice, False


picker = Picker()


class Client:
    def stamp(self, label):
        profile = getattr(self, "profile", None)
        if profile is not None and label not in profile:
            profile[label] = round((time.perf_counter() - self.t0) * 1000, 2)

    def __init__(self, cancel, root):
        self.cancel = cancel
        self.root = root
        self.events = queue.Queue()
        self.deadline = time.monotonic() + 145
        exe = shutil.which("codex.exe")
        if not exe:
            raise Problem("cli")
        self.proc = subprocess.Popen(
            command(exe),
            cwd=root,
            env=environment(),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        self.reader = threading.Thread(target=self.consume, daemon=True)
        self.reader.start()

    def consume(self):
        try:
            for line in self.proc.stdout:
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                self.events.put(event)
        finally:
            self.events.put(None)

    def check(self):
        if self.cancel.is_set():
            raise Problem("cancel")
        if time.monotonic() > self.deadline:
            raise Problem("timeout")

    def send(self, method, params, key=None):
        self.check()
        data = {"method": method, "params": params}
        if key is not None:
            data["id"] = key
        self.proc.stdin.write(
            (
                json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
            ).encode()
        )
        self.proc.stdin.flush()

    def next(self):
        while True:
            self.check()
            try:
                ev = self.events.get(timeout=0.08)
            except queue.Empty:
                continue
            if ev is None:
                note("stdio closed", self.proc.poll())
                raise Problem("provider")
            if "id" in ev and "method" in ev:
                raise Problem("tool")
            if ev.get("error"):
                fail_for(ev["error"])
            return ev

    def wait(self, key):
        while True:
            ev = self.next()
            if ev.get("id") == key:
                return ev["result"]

    def select_model(self):
        # Read the signed-in provider's current picker. Do not inherit the desktop profile's model.
        cursor = None
        for page in range(8):
            params = {"limit": 100, "includeHidden": False}
            if cursor:
                params["cursor"] = cursor
            self.send("model/list", params, 20 + page)
            models = self.wait(20 + page)
            for info in models.get("data", []):
                if info.get("hidden") or not info.get("isDefault"):
                    continue
                model = info.get("model")
                if not isinstance(model, str) or not model.strip():
                    continue
                if (
                    info.get("inputModalities")
                    and "text" not in info["inputModalities"]
                ):
                    continue
                efforts = {
                    e.get("reasoningEffort")
                    for e in info.get("supportedReasoningEfforts", [])
                }
                effort = (
                    "low" if "low" in efforts else info.get("defaultReasoningEffort")
                )
                return model, effort if effort in efforts else None
            cursor = models.get("nextCursor")
            if not cursor:
                break
        raise Problem("model_catalog")

    def start(self):
        self.send(
            "initialize",
            {
                "clientInfo": {
                    "name": "office_hours",
                    "version": "0.2.0",
                    "title": "Office Hours",
                }
            },
            1,
        )
        info = self.wait(1) or {}
        self.stamp("initialized")
        self.send("initialized", {})
        self.send("account/read", {"refreshToken": False}, 2)
        acct = self.wait(2)
        self.stamp("account")
        if (acct.get("account") or {}).get("type") != "chatgpt":
            raise Problem("login")
        (self.model, self.effort), hit = picker.choose(
            acct["account"], info.get("userAgent"), self.select_model
        )
        if hasattr(self, "profile"):
            self.profile["cached"] = hit
        self.stamp("catalog")
        self.send(
            "thread/start",
            {
                "cwd": self.root,
                "ephemeral": True,
                "modelProvider": "openai",
                "model": self.model,
                "approvalPolicy": "never",
                "sandbox": "read-only",
                "personality": "none",
                "config": {
                    "web_search": "disabled",
                    "project_doc_max_bytes": 0,
                    "mcp_servers": {},
                    "features": {
                        k: False
                        for k in [
                            "plugins",
                            "shell_tool",
                            "memories",
                            "multi_agent",
                            "apps",
                            "hooks",
                            "browser_use",
                            "computer_use",
                        ]
                    },
                },
            },
            3,
        )
        data = self.wait(3)
        # The CLI must never load course/project instructions. A short local
        # language preference is allowed, arbitrary home instructions are not.
        for source in data.get("instructionSources") or ():
            path = Path(source)
            if (
                path != Path.home() / ".codex" / "AGENTS.md"
                or path.stat().st_size > 160
                or path.read_text(encoding="utf-8-sig").strip().splitlines()
                != ["## Language Preferences", "- 用中文和我对话"]
            ):
                raise Problem("isolation")
        if (
            data.get("modelProvider") != "openai"
            or data["sandbox"]["type"] != "readOnly"
        ):
            raise Problem("isolation")
        if data.get("model") != self.model:
            raise Problem("model_catalog")
        self.thread = data["thread"]["id"]
        self.stamp("thread")

    def close(self):
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=0.65)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait(timeout=3)
        self.reader.join(timeout=1)
        self.proc.stdout.close()

    def run(self, prompt, ids, emit):
        self.request_id = getattr(self, "request_id", 100) + 1
        self.send(
            "turn/start",
            {
                "threadId": self.thread,
                "input": [{"type": "text", "text": prompt}],
                "model": self.model,
                **({"effort": self.effort} if self.effort else {}),
                "outputSchema": Answer.model_json_schema(),
            },
            self.request_id,
        )
        self.stamp("submitted")
        previous = []
        stream = {}
        final = None
        while True:
            ev = self.next()
            method = ev.get("method", "")
            p = ev.get("params", {})
            if p.get("threadId") not in (None, self.thread):
                continue
            if method == "error":
                fail_for(p.get("error"))
            if method in ("turn/started", "turn/completed", "item/completed"):
                note(
                    method,
                    (p.get("item") or {}).get("type", ""),
                    (p.get("turn") or {}).get("status", ""),
                )
            if method == "thread/tokenUsage/updated":
                usage = (p.get("tokenUsage") or {}).get("last") or {}
                if hasattr(self, "profile") and isinstance(
                    usage.get("inputTokens"), int
                ):
                    for field in (
                        "inputTokens",
                        "cachedInputTokens",
                        "outputTokens",
                        "reasoningOutputTokens",
                        "totalTokens",
                    ):
                        if type(usage.get(field)) is int:
                            self.profile[field] = usage[field]
            if method == "thread/compacted" or (
                method in ("item/started", "item/completed")
                and (p.get("item") or {}).get("type") == "contextCompaction"
            ):
                self.profile["compacted"] = True
            if method == "turn/started":
                self.stamp("accepted")
            if method == "item/agentMessage/delta":
                self.stamp("delta")
                key = p["itemId"]
                raw = stream[key] = stream.get(key, "") + p["delta"]
                if len(raw) > 32000:
                    raise Problem("format")
                now = draft_parts(raw, ids)
                if now and now != previous:
                    self.stamp("body")
                    previous = now
                    emit({"type": "parts", "paragraphs": now})
            if method in ("item/completed", "item/started"):
                item = p.get("item", {})
                if item.get("type") in (
                    "commandExecution",
                    "fileChange",
                    "mcpToolCall",
                    "webSearch",
                    "dynamicToolCall",
                    "collabAgentToolCall",
                ):
                    raise Problem("tool")
                if (
                    method == "item/completed"
                    and item.get("type") == "agentMessage"
                    and item.get("phase") != "commentary"
                ):
                    final = item.get("text")
            if method == "turn/completed":
                turn = p["turn"]
                if turn.get("status") != "completed":
                    fail_for(turn.get("error"))
                if not final and stream:
                    final = list(stream.values())[-1]
                if not final:
                    raise Problem("format")
                return parse(final, ids)
