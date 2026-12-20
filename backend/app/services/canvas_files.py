"""Check one current Canvas descriptor per file. Transfer originals only when needed."""
from dataclasses import dataclass, field
from hashlib import sha256
from pathlib import Path

from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasError
from app.services.canvas_attachments import FileLink, download_original, file_metadata, is_pdf, local_files, save_image
from app.services.file_formats import ORIGINALS, document_name
from app.services.materials import prepare_material


def _version(source):
    # Canvas exposes different clocks for the file entry and the underlying bytes.
    updated = source.get("updated_at") or ""
    modified = source.get("modified_at") or ""
    return f"{updated}|{modified}" if updated or modified else ""


def _format(source, link):
    name = document_name(source)
    if is_pdf(source, hint=bool(link and link.pdf_hint)):
        return "pdf", name
    suffix = Path(name).suffix.lower()
    if suffix == ".pdf":
        raise UseCaseError("invalid", "Canvas did not identify the file as a PDF")
    if suffix == ".txt":
        return "uploaded_text", name
    if suffix in ORIGINALS:
        return "attachment", Path(name).stem[:255-len(suffix)] + suffix
    return None, name


@dataclass
class FilePlan:
    """Collect each course file once even if it has several entry points."""
    listed: dict[int, dict]
    retry: dict[int, bool]
    linked: dict[int, FileLink] = field(default_factory=dict)
    images: dict[int, set] = field(default_factory=dict)

    def metadata(self, canvas, external_id, work, errors):
        def descriptor(fid):
            link = self.linked.get(fid) or FileLink(fid, "", False, 0)
            return file_metadata(canvas, external_id, link)

        result = self.listed.copy()
        missing = sorted((self.images.keys() | self.linked.keys() | self.retry.keys()) - self.listed.keys())
        for fid, source, error in work.read("files", missing, descriptor):
            document = fid in self.linked or fid in self.retry
            if error:
                label = "linked file" if document else "inline image"
                errors.append(f"{label} {fid}: {error}")
                continue
            result[fid] = source
            if document:
                self.listed[fid] = source
        return result


def _unchanged(source, version, previous, saved):
    if not version or not previous or previous.file_version != version:
        return False
    return saved and saved.material_id and source.get("size", saved.size) == saved.size


def collect_files(plan, canvas, db, batch, work):
    local = local_files(db, batch.course_id, plan.linked.keys() | plan.listed.keys() | plan.retry.keys())
    metadata = plan.metadata(canvas, batch.external_id, work, batch.errors)
    overrides = {}
    transfers = {}

    def failed(fid, exc):
        label = "file" if fid in plan.listed else "inline image"
        batch.errors.append(f"{label} {fid}: {exc}")
        forbidden = (isinstance(exc, CanvasError) and exc.status_code in (401, 403, 404)
                     or isinstance(exc, UseCaseError) and exc.kind == "forbidden")
        overrides["files", str(fid)] = ("needs_access" if forbidden else "failed", str(exc))

    for fid, source in metadata.items():
        try:
            inline = fid in plan.images
            if inline and source.get("locked_for_user") is not False:
                raise UseCaseError("forbidden", "Image is restricted.")
            kind, name = _format(source, plan.linked.get(fid)) if fid in plan.listed else (None, "")
            if not kind and not inline:
                continue
            previous = batch.existing.get(("files", str(fid)))
            saved = local.get(fid)
            version = _version(source)
            verify_bytes = work.full or fid in plan.retry or inline
            if not verify_bytes and _unchanged(source, version, previous, saved):
                continue
            transfers[fid] = (kind, name, version)
        except UseCaseError as exc:
            failed(fid, exc)

    def download(fid):
        return download_original(canvas, metadata[fid], linked=fid in plan.linked or fid in plan.images or plan.retry.get(fid, False),
                                 pdf=transfers[fid][0] == "pdf")

    for fid, raw, error in work.read("downloads", transfers, download):
        if error:
            failed(fid, error)
            continue
        key = ("files", str(fid))
        kind, name, version = transfers[fid]
        try:
            if fid in plan.images and save_image(batch.course_id, fid, raw):
                batch.image_changes.update(plan.images[fid])
            if not kind:
                continue
            prior = batch.existing.get(key)
            saved = local.get(fid)
            if not (prior and saved and saved.material_id and prior.content_hash == sha256(raw).hexdigest()):
                title = name[:240] if kind == "attachment" else Path(name).stem[:240]
                batch.prepared[key] = prepare_material(batch.course_id, title, raw, kind, Path(name).name[:255])
            # A failed transfer must never advance the verified version.
            metadata[fid]["_version"] = version
        except UseCaseError as exc:
            failed(fid, exc)
    return overrides
