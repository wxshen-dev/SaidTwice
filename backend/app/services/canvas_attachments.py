"""Resolve file links in saved Canvas HTML. A preview never contacts Canvas."""

import re
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.contracts.schemas import CanvasFile, CanvasImage, PassagePage
from app.core.config import settings
from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasClient
from app.services.canvas_images import image_refs, image_path, media_type
from app.services.canvas_links import course_path
from app.services.canvas_sync_issues import sync_issues
from app.persistence.models import CanvasLink, CanvasResource, Material, SyncRun
from app.services import materials


@dataclass(frozen=True)
class FileLink:
    file_id: int
    name: str
    pdf_hint: bool
    block: int


def file_links(raw: bytes, course: int, origin: str) -> list[FileLink]:
    """Read the saved href, not the display text or a caller-supplied URL."""
    return _file_links(*materials.html_document(raw), course, origin)


def _file_links(document, blocks, course: int, origin: str) -> list[FileLink]:
    positions = {id(block): i for i, block in enumerate(blocks, 1)}
    links = {}
    for anchor in document.find_all("a", href=True):
        path = course_path(anchor["href"], origin, course)
        match = re.fullmatch(r"files/([1-9]\d{0,17})(?:/(?:download|preview))?", path)
        if not match:
            continue
        fid = int(match[1])
        label = anchor.get_text(" ", strip=True)
        title = anchor.get("title", "").strip()
        hint = any(s.lower().endswith(".pdf") for s in (label, title, anchor.get("download", "")))
        # A link in a heading/table outside indexed text belongs to the page.
        # Never invent a passage or shift existing evidence locators.
        index = next((positions[id(p)] for p in anchor.parents if id(p) in positions), 0)
        links[index, fid] = FileLink(fid, label or title or f"File {fid}", hint, index)
    return list(links.values())


def is_pdf(metadata: dict, *, hint: bool = False) -> bool:
    mime = str(metadata.get("content-type") or metadata.get("content_type") or "").split(";")[0].strip().lower()
    if mime and mime != "application/octet-stream":
        return mime == "application/pdf"
    suffix = Path(str(metadata.get("display_name") or metadata.get("filename") or "")).suffix
    return suffix.lower() == ".pdf" if suffix else hint


def file_metadata(canvas: CanvasClient, course: int, link: FileLink) -> dict:
    metadata = canvas.get(f"/api/v1/courses/{course}/files/{link.file_id}")
    if not isinstance(metadata, dict) or metadata.get("id") != link.file_id or metadata.get("locked_for_user"):
        raise UseCaseError("forbidden", "Canvas did not grant access to this file.")
    return {**metadata, "display_name": metadata.get("display_name") or metadata.get("filename") or link.name,
            "html_url": f"{canvas.origin}/courses/{course}/files/{link.file_id}"}


def download_original(canvas: CanvasClient, metadata: dict, *, linked: bool, pdf: bool) -> bytes:
    # A link-only file may be hidden from Files. Require an actual course link,
    # explicit unlocked status and Canvas's own download URL for that case.
    if metadata.get("locked_for_user") or (
        metadata.get("hidden_for_user") and not (linked and metadata.get("locked_for_user") is False)
    ):
        raise UseCaseError("forbidden", "Canvas did not grant access to this file.")
    raw = canvas.download_file(metadata)
    if pdf and (not raw.startswith(b"%PDF-") or b"%%EOF" not in raw[-2048:]):
        raise UseCaseError("unsupported_media", "Canvas did not return a complete PDF.")
    if isinstance(metadata.get("size"), int) and metadata["size"] != len(raw):
        raise UseCaseError("invalid", "The downloaded size does not match the Canvas file.")
    return raw


def _path(relative: str) -> Path:
    root = materials.DATA_ROOT.resolve()
    path = (root / relative).resolve()
    if not path.is_relative_to(root):
        raise UseCaseError("not_found", "File is outside the material store.")
    return path


@dataclass(frozen=True)
class LocalFile:
    material_id: int | None
    name: str
    extension: str
    size: int | None


def local_files(db: Session, course_id: int, ids: set[int]) -> dict[int, LocalFile]:
    if not ids:
        return {}
    rows = db.execute(
        select(CanvasResource.external_id, Material.id, Material.storage_path, Material.original_name)
        .join(Material, Material.id == CanvasResource.material_id)
        .where(CanvasResource.course_id == course_id, CanvasResource.resource_type == "files",
               CanvasResource.external_id.in_([str(fid) for fid in ids]),
               Material.course_id == course_id, Material.is_current)
    ).all()
    db.rollback()
    result = {}
    for fid, mid, path, name in rows:
        original = _path(path)
        size = original.stat().st_size if original.is_file() else None
        result[int(fid)] = LocalFile(mid if size is not None else None, name or "File", original.suffix[1:], size)
    return result


def mark_unavailable_links(document, blocks, page: PassagePage, course: int, origin: str,
                           unavailable: set[str]) -> None:
    """Place markers in the same text coordinate system as html_passages, never in saved evidence."""
    if not unavailable:
        return
    anchors = {}
    positions = {id(block) for block in blocks}
    for anchor in document.find_all("a", href=True):
        path = course_path(anchor["href"], origin, course)
        if path.startswith("files/"):
            path = path.removesuffix("/preview").removesuffix("/download")
        if path not in unavailable:
            continue
        if not any(id(parent) in positions for parent in anchor.parents):
            label = anchor.get_text(" ", strip=True) or anchor.get("title")
            if label and not page.offset:
                page.unavailable_links.append(label)
            continue
        anchors[id(anchor)] = anchor

    if not anchors:
        return
    for item in page.items:
        if not (1 <= item.locator_index <= len(blocks)):
            continue
        block = blocks[item.locator_index - 1]
        # Old saved HTML may have been parsed using a different block layout.
        if block.get_text(" ", strip=True) != item.text:
            continue
        ends = {}
        offset = 0
        for node in block.strings:
            value = node.strip()
            if not value:
                continue
            offset += len(value) + int(offset > 0)
            owner = next((id(p) for p in node.parents if id(p) in anchors), None)
            if owner is not None:
                ends[owner] = offset
        item.unavailable_after = list(ends.values())


def attach_local_files(db: Session, course_id: int, material_id: int, relative: str, page: PassagePage) -> None:
    latest_error = (select(SyncRun.error).where(SyncRun.course_id == course_id)
                    .order_by(SyncRun.created_at.desc(), SyncRun.id.desc()).limit(1).scalar_subquery())
    parent = db.execute(
        select(CanvasLink.external_course_id, CanvasResource.file_ids, latest_error.label("sync_error"))
        .outerjoin(CanvasResource, (CanvasResource.course_id == CanvasLink.course_id)
                   & (CanvasResource.material_id == material_id))
        .where(CanvasLink.course_id == course_id)
    ).first()
    db.rollback()
    path = _path(relative)
    if not parent or not settings.canvas_base_url or not path.is_file():
        return
    blocks = {item.locator_index: item for item in page.items}
    raw = path.read_bytes()
    document, html_blocks = materials.html_document(raw)
    links = _file_links(document, html_blocks, parent.external_course_id, settings.canvas_base_url)
    unavailable = sync_issues(parent.sync_error).unavailable_paths
    mark_unavailable_links(document, html_blocks, page, parent.external_course_id,
                           settings.canvas_base_url, unavailable)
    for ref in image_refs(raw, parent.external_course_id, settings.canvas_base_url):
        if ref.block in blocks or (not ref.block and not page.offset):
            target = blocks[ref.block] if ref.block else page
            target.images.append(CanvasImage(file_id=ref.file_id, alt=ref.alt,
                available=image_path(course_id, ref.file_id).is_file(),
                unavailable_in_canvas=f"files/{ref.file_id}" in unavailable))
    extra = set(parent.file_ids or []) - {link.file_id for link in links} if not page.offset else set()
    links = [link for link in links if link.block in blocks or (not link.block and not page.offset)]
    local = local_files(db, course_id, extra | {link.file_id for link in links})
    for fid in sorted(extra):
        if fid in local:
            links.append(FileLink(fid, local[fid].name, False, 0))
    for link in links:
        saved = local.get(link.file_id)
        if f"files/{link.file_id}" in unavailable and not (saved and saved.material_id):
            continue
        if not saved and not link.pdf_hint:
            continue
        file = CanvasFile(file_id=link.file_id, name=link.name, extension=saved.extension if saved else "pdf",
                          material_id=saved.material_id if saved else None)
        if not link.block:
            page.attachments.append(file)
        elif file.extension == "pdf":
            blocks[link.block].pdfs.append(file)
        else:
            blocks[link.block].files.append(file)


def save_pdf(db: Session, canvas: CanvasClient, course_id: int, material_id: int, file_id: int) -> CanvasFile:
    parent = db.execute(
        select(Material.storage_path, CanvasLink.external_course_id)
        .join(CanvasLink, CanvasLink.course_id == Material.course_id)
        .where(Material.id == material_id, Material.course_id == course_id,
               Material.source_kind == "canvas_html", Material.is_current)
    ).one_or_none()
    db.rollback()
    if not parent or not _path(parent.storage_path).is_file():
        raise UseCaseError("not_found", "Saved Canvas page not found.")
    course = parent.external_course_id
    links = file_links(_path(parent.storage_path).read_bytes(), course, canvas.origin)
    link = next((p for p in links if p.file_id == file_id), None)
    if not link:
        raise UseCaseError("not_found", "This page has no such file link.")
    pdf = CanvasFile(file_id=file_id, name=link.name)
    local = local_files(db, course_id, {file_id})
    if file_id in local and local[file_id].material_id:
        if local[file_id].extension != "pdf":
            raise UseCaseError("unsupported_media", "The Canvas attachment is not a PDF.")
        pdf.material_id = local[file_id].material_id
        return pdf

    metadata = file_metadata(canvas, course, link)
    if not is_pdf(metadata, hint=link.pdf_hint):
        raise UseCaseError("unsupported_media", "The Canvas attachment is not a PDF.")
    raw = download_original(canvas, metadata, linked=True, pdf=True)
    name = str(metadata.get("display_name") or pdf.name)
    prepared = materials.prepare_material(course_id, Path(name).stem[:240], raw, "pdf", name[:255])
    try:
        resource = db.scalar(select(CanvasResource).where(
            CanvasResource.course_id == course_id, CanvasResource.resource_type == "files",
            CanvasResource.external_id == str(file_id)).with_for_update())
        if resource is None:
            resource = CanvasResource(course_id=course_id, resource_type="files", external_id=str(file_id))
        elif resource.material_id:
            old = materials.require_material(db, course_id, resource.material_id)
            if _path(old.storage_path).is_file():
                pdf.material_id = old.id
                db.rollback()
                _path(str(prepared.relative)).unlink(missing_ok=True)
                return pdf
            old.is_current = False
        material = materials.add_prepared_material(db, course_id, prepared)
        resource.material_id = material.id
        resource.title = name[:240]
        resource.html_url = f"{canvas.origin}/courses/{course}/files/{file_id}"
        resource.status = material.status
        resource.content_hash = prepared.content_hash
        resource.error = None
        db.add(resource)
        pdf.material_id = material.id
        db.commit()
    except Exception:
        db.rollback()
        _path(str(prepared.relative)).unlink(missing_ok=True)
        raise
    return pdf


def save_image(course_id: int, fid: int, raw: bytes) -> bool:
    """A replacement may have the same dimensions and byte count."""
    media_type(raw[:16])
    path = image_path(course_id, fid)
    existed = path.is_file()
    if existed and path.read_bytes() == raw:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix("." + uuid4().hex)
    try:
        temp.write_bytes(raw)
        temp.replace(path)
        return existed
    finally:
        temp.unlink(missing_ok=True)
