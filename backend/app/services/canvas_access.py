"""Canvas access use cases."""

from app.core.config import settings


def status():
    return {"configured": bool(settings.canvas_base_url and settings.canvas_token), "base_url": settings.canvas_base_url, "real_connection_verified": False}


def courses(canvas):
    items = [{"id": item["id"], "name": item.get("name"), "course_code": item.get("course_code")}
             for item in canvas.courses() if isinstance(item.get("id"), int)]
    return {"items": items}


def test_connection(canvas):
    result = courses(canvas)
    return {**result, "connected": True, "accessible_course_count": len(result["items"]),
            "scope": "student_read_only"}


def preview(external_id, canvas):
    return {"external_course_id": external_id, "modules": canvas.preview_modules(external_id)}
