"""Only synthetic fixture pages and a local PDF. No real credentials or network."""

from io import BytesIO

import httpx
import pytest
from pypdf import PdfWriter
from sqlalchemy import event

from app.api.canvas import get_canvas
from app.core.config import settings
from app.integrations.canvas_client import CanvasClient
from app.main import app
from app.persistence.models import CanvasLink, Course
from app.services import materials, learning_materials
from app.services.canvas_attachments import file_links
from test_phase1 import client, database  # noqa: F401


def test_pdf_extraction_keeps_physical_pages_without_postgres_nuls(monkeypatch):
    from types import SimpleNamespace

    pages = [SimpleNamespace(extract_text=lambda t=t: t) for t in ("A\x00B", "\x00", "C")]
    monkeypatch.setattr(materials, "PdfReader", lambda _: SimpleNamespace(pages=pages))
    assert materials.pdf_passages(b"fixture") == [("pdf_page", 1, "A B"), ("pdf_page", 3, "C")]


@pytest.mark.parametrize("count", [10, 100])
def test_sync_embedded_pdfs_without_file_listing(client, database, tmp_path, monkeypatch, count):
    from app.services import canvas_import

    monkeypatch.setattr(settings, "canvas_base_url", "https://canvas.test")
    for module in (materials, learning_materials, canvas_import):
        monkeypatch.setattr(module, "DATA_ROOT", tmp_path)
    with database[1].begin() as db:
        course = Course(name="Linked readings")
        db.add(course)
        db.flush()
        db.add(CanvasLink(course_id=course.id, external_course_id=7))
        cid = course.id
    html = '<p>Book citation only</p>' + "".join(
        f'<p><a href="/courses/7/files/{i}?wrap=1">Author {i}, 2025</a></p>'
        for i in range(1, count + 1)
    ) + ('''<h4><a href="/courses/7/files/1">Same file</a></h4>
        <p><a href="/courses/7/files/401">A word document</a></p>
        <p><a href="/courses/7/files/402">Locked</a></p>
        <p><a href="/courses/8/files/403">Other course.pdf</a></p>''')
    writer = PdfWriter()
    writer.add_blank_page(width=300, height=300)
    stream = BytesIO()
    writer.write(stream)
    raw = stream.getvalue()
    calls = []
    from zipfile import ZipFile
    doc = BytesIO()
    with ZipFile(doc, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", "<document/>")
    word = doc.getvalue()

    def respond(request):
        path = request.url.path
        assert request.method == "GET"
        if request.url.host == "download.test":
            assert "authorization" not in request.headers
            return httpx.Response(200, content=word if path == "/401" else raw)
        if path == "/api/v1/courses/7":
            return httpx.Response(200, json={"syllabus_body": html})
        if path.endswith("/files"):
            return httpx.Response(403)
        if "/files/" not in path:
            return httpx.Response(200, json=[])
        assert path.startswith("/api/v1/courses/7/files/")
        fid = int(path.rsplit("/", 1)[-1])
        calls.append(fid)
        return httpx.Response(200, json={
            "id": fid, "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" if fid == 401 else "application/pdf",
            "display_name": f"Chapter {fid}", "locked_for_user": fid == 402, "hidden_for_user": fid == 1,
            "url": f"https://download.test/{fid}", "size": len(word if fid == 401 else raw),
        })

    def fixture():
        with CanvasClient("https://canvas.test", "FIXTURE", transport=httpx.MockTransport(respond)) as c:
            yield c

    app.dependency_overrides[get_canvas] = fixture
    queries = []

    def capture(*args):
        queries.append(args[2])

    event.listen(database[0], "before_cursor_execute", capture)
    try:
        result = client.post(f"/canvas/courses/{cid}/sync")
        assert result.status_code == 200
        print("linked sync", count, len(queries))
        assert len(queries) <= 13
    finally:
        event.remove(database[0], "before_cursor_execute", capture)
    assert sorted(calls) == [*range(1, count + 1), 401, 402]
    assert len(list(tmp_path.rglob("*.pdf"))) == count
    mid = client.get(f"/courses/{cid}/library?group=Syllabus").json()["items"][0]["material_id"]
    detail = f"/courses/{cid}/materials/{mid}/passages"
    page = client.get(detail).json()
    assert not page["items"][0]["pdfs"]
    saved = client.get(detail, params={"offset": count+1}).json()["items"][0]["files"][0]
    assert saved["extension"] == "docx"
    response = client.get(f"/courses/{cid}/materials/{saved['material_id']}/original")
    assert response.content == word and "attachment" in response.headers["content-disposition"]
    assert ".docx" in response.headers["content-disposition"]
    pdf = page["items"][1]["pdfs"][0]
    assert pdf["name"] == "Author 1, 2025" and pdf["material_id"]
    assert page["attachments"][0]["material_id"] == pdf["material_id"]
    assert not client.get(detail + "?offset=1").json()["attachments"]
    # The syllabus already presents every original, including the Word file.
    library = f"/courses/{cid}/library"
    grouped = client.get(library, params={"view": "category"}).json()
    assert grouped["total"] == grouped["matched"] == 1
    assert grouped["groups"][0]["count"] == 1
    assert grouped["items"][0]["material_id"] == mid
    assert set(grouped["formats"]) == {"docx", "pdf"}
    assert client.get(library, params={"view": "all"}).json()["total"] == count + 2
    assert client.get(library, params={"view": "category", "focus_id": pdf["material_id"]}).json()[
        "focused"
    ]["material_id"] == pdf["material_id"]
    queries.clear()
    event.listen(database[0], "before_cursor_execute", capture)
    try:
        files = client.get(library, params={"view": "category", "format": "pdf", "limit": 100}).json()
        assert len(files["items"]) == files["matched"] == count
        assert len(queries) == 3
    finally:
        event.remove(database[0], "before_cursor_execute", capture)
    calls.clear()
    repeat = client.post(f"/canvas/courses/{cid}/sync")
    assert repeat.status_code == 200
    assert repeat.json()["resource_count"] == result.json()["resource_count"] == count + 2
    # A missing Files directory cannot make the previously linked files immutable.
    assert sorted(calls) == [*range(1, count + 1), 401, 402]
    assert repeat.json()["changed"] == 0
    assert len(list(tmp_path.rglob("*.pdf"))) == count
    assert client.get(detail).json() == page


def test_list_wrappers_are_not_evidence_and_real_repetition_is_preserved():
    raw = b"""<ol><li><p>Problem <strong>identification</strong></p></li>
    <li><p>Analysis</p><p>Analysis</p></li><li>Before <em>one</em>
    <ul><li>Nested</li><li><p>Second nested</p></li></ul>After</li>
    <li><p><a href="/courses/7/files/12">Evidence.pdf</a></p></li></ol>"""
    expected = ["Problem identification", "Analysis", "Analysis", "Before one",
                "Nested", "Second nested", "After", "Evidence.pdf"]
    assert materials.html_passages(raw) == [
        ("html_block", index, content) for index, content in enumerate(expected, 1)
    ]
    links = file_links(raw, 7, "https://canvas.test")
    assert [(link.block, link.file_id) for link in links] == [(8, 12)]


def test_restrict_pdf_links_to_the_saved_course():
    raw = b"""<p>Not a link.pdf</p>
    <p><a href="https://elsewhere.test/courses/7/files/1">Other host.pdf</a></p>
    <p><a href="/courses/8/files/2">Other class.pdf</a></p>
    <p><a href="/courses/7/files/3?x=1">Same.PDF</a>
       <a href="https://canvas.test/courses/7/files/4/download">Same.PDF</a></p>"""
    result = file_links(raw, 7, "https://canvas.test")
    assert [(link.block, link.file_id) for link in result] == [(4, 3), (4, 4)]


def seed(database, monkeypatch, tmp_path, count):
    monkeypatch.setattr(settings, "canvas_base_url", "https://canvas.test")
    for module in (materials, learning_materials):
        monkeypatch.setattr(module, "DATA_ROOT", tmp_path)
    raw = "".join(f'<p><a href="/courses/7/files/{i}">Reading {i}.pdf</a></p>'
                  for i in range(1, count+1)).encode()
    with database[1].begin() as db:
        course = Course(name="Attachment fixture")
        db.add(course)
        db.flush()
        db.add(CanvasLink(course_id=course.id, external_course_id=7))
        item = materials.prepare_material(course.id, "Reading", raw, "canvas_html", "fixture.html")
        mid = materials.add_prepared_material(db, course.id, item).id
    return f"/courses/{course.id}/materials/{mid}"


@pytest.mark.parametrize("count", [1, 2, 10, 100])
def test_one_batch_per_page(client, database, tmp_path, monkeypatch, count):
    url = seed(database, monkeypatch, tmp_path, count)
    queries = []

    def record(*args):
        queries.append(args[2])

    event.listen(database[0], "before_cursor_execute", record)
    try:
        page = client.get(url+"/passages?limit=100").json()
        assert len(queries) == 5
        assert [item["pdfs"][0]["file_id"] for item in page["items"]] == list(range(1, count+1))
        assert all(item["pdfs"][0]["material_id"] is None for item in page["items"])
    finally:
        event.remove(database[0], "before_cursor_execute", record)


def test_save_open_and_reuse_without_provider(client, database, tmp_path, monkeypatch):
    url = seed(database, monkeypatch, tmp_path, 4)
    buffer = BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=300, height=300)
    writer.write(buffer)
    raw = buffer.getvalue()
    calls = []

    def respond(request):
        assert request.method == "GET"
        calls.append(request.url.path)
        if request.url.host == "download.test":
            assert "authorization" not in request.headers
            return httpx.Response(200, content=raw if request.url.path == "/1" else b"<html>Login</html>")
        number = int(request.url.path.split("/")[-1])
        assert request.url.path == f"/api/v1/courses/7/files/{number}"
        if number == 2:
            return httpx.Response(403)
        return httpx.Response(200, json={"id": number, "url": f"https://download.test/{number}",
                                         "locked_for_user": number == 4})

    def fixture():
        with CanvasClient("https://canvas.test", "FIXTURE", transport=httpx.MockTransport(respond)) as c:
            yield c

    app.dependency_overrides[get_canvas] = fixture
    target = "/canvas"+url+"/pdfs/"
    assert client.post(target+"5").status_code == 404
    assert not calls
    result = client.post(target+"1")
    assert result.status_code == 200
    assert client.post(target+"1").json() == result.json()
    assert len(calls) == 2
    mid = result.json()["material_id"]
    original = url.rsplit("/", 1)[0]+f"/{mid}/original"
    assert client.get(original).content == raw
    items = client.get(url+"/passages").json()["items"]
    assert items[0]["pdfs"][0]["material_id"] == mid
    assert items[1]["pdfs"][0]["material_id"] is None
    assert client.post(target+"2").status_code == 403
    assert client.post(target+"3").status_code == 415
    assert client.post(target+"4").status_code == 403
    assert len(list(tmp_path.rglob("*.pdf"))) == 1
    assert len(calls) == 6


def test_linked_pages_discussions_and_inline_images(client, database, tmp_path, monkeypatch):
    from app.services import canvas_import
    from app.services.canvas_images import media_type
    from app.core.errors import UseCaseError

    monkeypatch.setattr(settings, "canvas_base_url", "https://canvas.test")
    for module in (materials, learning_materials, canvas_import):
        monkeypatch.setattr(module, "DATA_ROOT", tmp_path)
    with database[1].begin() as db:
        course = Course(name="Direct links")
        db.add(course)
        db.flush()
        db.add(CanvasLink(course_id=course.id, external_course_id=7))
        cid = course.id
    html = """<p>Chart <img alt="Chart" src="/courses/7/files/9/preview"></p>
      <p><a href="/courses/7/pages/old">Old name</a><a href="/courses/7/pages/current">New</a>
      例 📄 Repeat <a href="/courses/7/pages/missing"><strong>Repeat</strong></a> after
      <a href="/courses/7/discussion_topics/25">Discuss</a>
      <a href="/courses/7/discussion_topics/25">Repeat</a>
      <a href="/courses/8/pages/unrelated">Other</a>
      <img src="https://off.test/courses/7/files/10/preview"><img src="/courses/7/files/11/preview"></p>"""
    image = b"RIFF\x10\x00\x00\x00WEBPVP8 synthetic"
    assert media_type(image) == "image/webp"
    with pytest.raises(UseCaseError):
        media_type(b"RIFF\x10\x00\x00\x00WAVE")
    calls = []

    def respond(req):
        path = req.url.path
        calls.append(path)
        assert req.method == "GET"
        if req.url.host == "download.test":
            assert "authorization" not in req.headers
            return httpx.Response(200, content=image)
        assert req.url.host == "canvas.test" and path.startswith("/api/v1/courses/7")
        key = path.removeprefix("/api/v1/courses/7")
        if key == "":
            return httpx.Response(200, json={"syllabus_body": html})
        if key in ("/pages", "/pages/missing"):
            return httpx.Response(404)
        if key in ("/pages/old", "/pages/current"):
            return httpx.Response(200, json={"url":"current", "locked_for_user":False,
                "title":"Schedule","body":"<p>New <a href='/courses/7/pages/deep'>link</a></p>"})
        if key == "/discussion_topics/25":
            return httpx.Response(200, json={"id":25, "locked_for_user":False,
                "message":"<p>Topic</p>","title":"Discussion","entries":[{"message":"private"}]})
        if key == "/files/9":
            return httpx.Response(200, json={"id":9,"size":len(image),"content-type":"image/jpeg",
                 "url":"https://download.test/9","locked_for_user":False})
        if key == "/files/11":
            return httpx.Response(403)
        assert key in ("/modules", "/assignments", "/discussion_topics", "/quizzes", "/files")
        return httpx.Response(200, json=[])

    def fixture():
        with CanvasClient("https://canvas.test", "FIXTURE", transport=httpx.MockTransport(respond)) as canvas:
            yield canvas

    app.dependency_overrides[get_canvas] = fixture
    root = f"/canvas/courses/{cid}"
    for _ in range(2):
        sync = client.post(root + "/sync")
        assert sync.status_code == 200 and sync.json()["resource_count"] == 3
        assert sync.json()["ready_count"] == 3
        report = client.get(root + "/summary").json()["last_sync"]
        assert not sync.json()["sync_failed"] and not report["sync_failed"]
        assert report["unavailable_lists"] == ["pages"]
        assert report["failed_reads"] == {"page": 1, "image": 1}
    assert calls.count("/api/v1/courses/7/discussion_topics/25") == 2
    assert calls.count("/9") == 2  # Neither version nor checksum, same byte count is inconclusive.
    calls.clear()
    rows = client.get(f"/courses/{cid}/library?view=all").json()["items"]
    assert len(rows) == 3
    for row in rows:
        mid = row["material_id"]
        data = client.get(f"/courses/{cid}/materials/{mid}/passages").json()
        assert "private" not in str(data)
        if row["resource_type"] == "syllabus":
            assert data["items"][0]["images"] == [{"file_id":9,"alt":"Chart","available":True,
                                                      "unavailable_in_canvas":False}]
            assert data["items"][0]["unavailable_after"] == []
            block = data["items"][1]
            assert block["unavailable_after"] == [block["text"].index(" after")]
            assert block["images"][0]["unavailable_in_canvas"]
            assert not client.get(f"/courses/{cid}/materials/{mid}/passages?limit=1").json()["items"][0]["unavailable_after"]
            assert client.get(f"/courses/{cid}/materials/{mid}/passages?offset=1").json()["items"][0] == block
            assert not data["items"][1]["images"][0]["available"]
    local = client.get(root + "/images/9")
    assert local.content == image and local.headers["content-type"] == "image/webp"
    assert client.get(f"/canvas/courses/{cid+1}/images/9").status_code == 404
    assert client.get(root + "/images/11").status_code == 404
    assert calls == []

@pytest.mark.parametrize("entry", [
    "linked page old: Canvas returned HTTP 404",
    "inline image 8: Canvas returned HTTP 410",
    "linked file 5: Canvas did not grant access to this file.",
    "linked discussion 3: unavailable",
    "files: Canvas returned HTTP 403; pages: Canvas returned HTTP 404",
])
def test_unavailable_links_are_not_operational_failures(entry):
    from app.services.canvas_sync_issues import sync_issues

    assert not sync_issues(entry).sync_failed
    for failure in ("assignments: Canvas returned HTTP 403", "files: Canvas returned HTTP 401",
                    "linked page old: Canvas returned HTTP 429", "inline image 4: Canvas connection failed: ReadTimeout",
                    "pages: Canvas returned HTTP 503"):
        assert sync_issues(entry + "; " + failure).sync_failed
