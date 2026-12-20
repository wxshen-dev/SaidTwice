"""Course-scoped question, citation lookup and progressive answer transport."""

import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from app.contracts.office_hours import Ask, Ticket
from app.integrations.office_codex import Problem
from app.persistence.database import get_db
from app.services.office_hours import tutor

database = Depends(get_db)
router = APIRouter(prefix="/courses/{course_id}/office-hours")


def checked(fn, *args):
    try:
        return fn(*args)
    except Problem as exc:
        code = str(exc)
        raise HTTPException(
            {"missing": 404, "disabled": 403, "busy": 409, "expired": 409}.get(
                code, 400
            ),
            code,
        ) from exc


@router.get("")
def overview(course_id: int, db=database):
    return checked(tutor.status, db, course_id)


@router.get("/sources")
def sources(
    course_id: int,
    q: str = Query("", max_length=180),
    offset: int = Query(0, ge=0),
    db=database,
):
    return checked(tutor.lookup, checked(tutor.library, db, course_id), q, offset)


@router.post("/ask")
def ask(course_id: int, payload: Ask, request: Request, db=database):
    if (
        request.headers.get("content-type", "").split(";")[0] != "application/json"
        or request.headers.get("sec-fetch-site") == "cross-site"
    ):
        raise HTTPException(403, "invalid")
    index = checked(tutor.library, db, course_id)
    flag = checked(tutor.reserve, course_id, payload)

    async def encode():
        async for event in tutor.events(index, payload, flag):
            yield json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n"

    return StreamingResponse(
        encode(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.post("/cancel")
def cancel(course_id: int, payload: Ticket):
    return {"cancelled": tutor.cancel(course_id, payload.ticket)}
