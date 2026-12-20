"""Small read-only Canvas REST client. No account calls occur without configuration."""

from collections.abc import Callable, Iterator
from ipaddress import ip_address
from typing import Self
from urllib.parse import urljoin, urlparse

import httpx


class CanvasError(Exception):
    def __init__(self, status_code: int | None, message: str):
        super().__init__(message)
        self.status_code = status_code


class CanvasClient:
    def __init__(self, base_url: str, token: str, *, transport: httpx.BaseTransport | None = None):
        base_url = base_url.rstrip("/")
        parts = urlparse(base_url)
        if parts.scheme != "https" or not parts.netloc or parts.path not in ("", "/") or parts.query or parts.fragment:
            raise ValueError("Canvas base URL must be an HTTPS origin, such as https://school.instructure.com")
        if not token.strip():
            raise ValueError("Canvas token is missing")
        self.origin = base_url
        self._client = httpx.Client(
            base_url=base_url,
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
            timeout=httpx.Timeout(15.0, read=45.0),
            follow_redirects=False,
            transport=transport,
        )
        self._download_client = httpx.Client(timeout=httpx.Timeout(15.0, read=60.0), follow_redirects=False, transport=transport)

    def __enter__(self) -> Self:
        return self

    def before_read(self, check: Callable[[], None]) -> None:
        """Check ongoing permission on every page and download redirect."""
        for client in (self._client, self._download_client):
            client.event_hooks["request"].append(lambda _request: check())

    def __exit__(self, *_exc: object) -> None:
        self._client.close()
        self._download_client.close()

    def _allowed(self, url: str) -> bool:
        candidate = urlparse(url)
        origin = urlparse(self.origin)
        return candidate.scheme == "https" and candidate.netloc == origin.netloc and candidate.path.startswith("/api/v1/")

    def get(self, path_or_url: str, **params: object) -> object:
        url = path_or_url if path_or_url.startswith("https://") else self.origin + path_or_url
        if not self._allowed(url):
            raise CanvasError(None, "Canvas API URL was outside the configured origin")
        try:
            response = self._client.get(url, params=params or None)
        except httpx.RequestError as exc:
            raise CanvasError(None, f"Canvas connection failed: {type(exc).__name__}") from exc
        if response.status_code >= 400:
            raise CanvasError(response.status_code, f"Canvas returned HTTP {response.status_code}")
        try:
            return response.json()
        except ValueError as exc:
            raise CanvasError(response.status_code, "Canvas returned invalid JSON") from exc

    def pages(self, path: str, **params: object) -> Iterator[dict]:
        url = self.origin + path
        seen: set[str] = set()
        for _ in range(50):
            if not self._allowed(url) or url in seen:
                raise CanvasError(None, "Canvas pagination URL is invalid or repeated")
            seen.add(url)
            try:
                response = self._client.get(url, params=params or None)
            except httpx.RequestError as exc:
                raise CanvasError(None, f"Canvas connection failed: {type(exc).__name__}") from exc
            if response.status_code >= 400:
                raise CanvasError(response.status_code, f"Canvas returned HTTP {response.status_code}")
            try:
                data = response.json()
            except ValueError as exc:
                raise CanvasError(response.status_code, "Canvas returned invalid JSON") from exc
            if not isinstance(data, list):
                raise CanvasError(response.status_code, "Canvas list response was not an array")
            for item in data:
                if isinstance(item, dict):
                    yield item
            next_link = response.links.get("next", {}).get("url")
            if not next_link:
                return
            url = next_link
            params = {}
        raise CanvasError(None, "Canvas pagination exceeded 50 pages")

    def courses(self) -> list[dict]:
        return list(self.pages("/api/v1/courses", enrollment_type="student", per_page=100,
                               **{"include[]": ["term"]}))

    def assignments(self, course_id: int) -> list[dict]:
        items = list(self.pages(f"/api/v1/courses/{course_id}/assignments",
                                **{"per_page": 100, "include[]": ["submission"]}))
        # Retain only the current user's ID for the private join and the public status fields.
        for item in items:
            submission = item.get("submission") or {}
            item["_student_id"] = submission.get("user_id")
            item["submission"] = {key: submission.get(key) for key in
                                  ("submitted_at", "workflow_state", "missing", "late", "excused")}
        return items

    def own_submissions(self, course_id: int) -> Iterator[dict]:
        # Omitting student_ids scopes this endpoint to the calling user. Never use "all".
        return self.pages(f"/api/v1/courses/{course_id}/students/submissions", **{
            "per_page": 100, "include[]": ["submission_history", "submission_comments", "rubric_assessment"],
        })

    def preview_modules(self, course_id: int) -> list[dict]:
        modules = list(self.pages(f"/api/v1/courses/{course_id}/modules", **{"include[]": ["items", "content_details"], "per_page": 100}))
        result: list[dict] = []
        for module in modules:
            module_id = module.get("id")
            if not isinstance(module_id, int):
                continue
            items = module.get("items")
            if not isinstance(items, list):
                items = list(self.pages(f"/api/v1/courses/{course_id}/modules/{module_id}/items", per_page=100))
            result.append({"id": module_id, "name": module.get("name") or "Untitled module", "position": module.get("position") or 0, "items": items})
        return result

    def course_detail(self, course_id: int) -> dict:
        detail = self.get(f"/api/v1/courses/{course_id}", **{"include[]": ["syllabus_body", "term"]})
        if not isinstance(detail, dict):
            raise CanvasError(None, "Canvas course response was not an object")
        return detail

    def download_file(self, file: dict, *, max_bytes: int = 20 * 1024 * 1024) -> bytes:
        url = file.get("url")
        if not isinstance(url, str):
            raise CanvasError(403, "Canvas file has no accessible download URL")
        if isinstance(file.get("size"), int) and file["size"] > max_bytes:
            raise CanvasError(413, "Canvas file exceeds the local 20 MB import limit")
        try:
            for _ in range(4):
                parsed = urlparse(url)
                if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.hostname == "localhost":
                    raise CanvasError(None, "Canvas file download URL is invalid")
                try:
                    if not ip_address(parsed.hostname).is_global:
                        raise CanvasError(None, "Canvas file download URL is not public")
                except ValueError:
                    pass
                with self._download_client.stream("GET", url) as response:
                    if 300 <= response.status_code < 400:
                        location = response.headers.get("location")
                        if not location:
                            raise CanvasError(response.status_code, "Canvas file redirect had no destination")
                        url = urljoin(url, location)
                        continue
                    if response.status_code >= 400:
                        raise CanvasError(response.status_code, f"Canvas file download returned HTTP {response.status_code}")
                    chunks = []
                    total = 0
                    for chunk in response.iter_bytes():
                        total += len(chunk)
                        if total > max_bytes:
                            raise CanvasError(413, "Canvas file exceeds the local 20 MB import limit")
                        chunks.append(chunk)
                    return b"".join(chunks)
            raise CanvasError(None, "Canvas file redirected too many times")
        except httpx.RequestError as exc:
            raise CanvasError(None, f"Canvas file download failed: {type(exc).__name__}") from exc
