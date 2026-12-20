"""Translate use-case failures to the existing HTTP error contract."""

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasError


_HTTP_STATUS = {
    "not_found": 404,
    "too_large": 413,
    "unsupported_media": 415,
    "conflict": 409,
    "invalid": 422,
    "forbidden": 403,
    "unavailable": 503,
}


def use_case_error_response(_request: Request, error: UseCaseError) -> JSONResponse:
    return JSONResponse(status_code=_HTTP_STATUS[error.kind], content={"detail": error.detail})


def canvas_error_response(_request: Request, error: CanvasError) -> JSONResponse:
    status = error.status_code if error.status_code in (401, 403, 404, 429) else 502
    return JSONResponse(status_code=status, content={"detail": str(error)})
