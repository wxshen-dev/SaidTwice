"""Single-process coordination for read-only course refreshes. Never share a DB session with workers."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import BoundedSemaphore, Event, Lock
from time import monotonic

from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasError

_WORKERS = 6
_network = BoundedSemaphore(_WORKERS)
_lock = Lock()
_active = {}
_denied = {}


def progress(course_id):
    with _lock:
        state = _active.get(course_id)
        return state.copy() if state else None


@contextmanager
def course_work(course_id, *, full=False, cancelled=None):
    with _lock:
        if course_id in _active:
            raise UseCaseError("conflict", "A Canvas sync is already running for this course.")
        state = _active[course_id] = {"stage": "catalog", "done": 0, "total": 0}
    try:
        with ThreadPoolExecutor(max_workers=_WORKERS, thread_name_prefix="canvas") as pool:
            yield SyncWork(pool, state, full, cancelled)
    finally:
        with _lock:
            del _active[course_id]


class SyncWork:
    def __init__(self, pool, state, full, cancelled):
        self.pool = pool
        self.state = state
        self.full = full
        self.cancelled = cancelled
        self.dates = {}

    def check(self):
        if self.cancelled and self.cancelled():
            raise UseCaseError("conflict", "Canvas auto-sync stopped.")

    def stage(self, name, total=0):
        with _lock:
            self.state.update(stage=name, done=0, total=total)

    def read(self, stage, items, fetch):
        """Bound simultaneous transfers and preserve input order for deterministic merging."""
        if not items:
            return
        self.stage(stage, len(items))
        stopped = Event()

        def get(item):
            with _network:
                if stopped.is_set():
                    return None
                try:
                    return fetch(item)
                except CanvasError as error:
                    if error.status_code in (401, 429):
                        stopped.set()
                        raise
                    return error
                except UseCaseError as error:
                    return error
                finally:
                    with _lock:
                        self.state["done"] += 1

        # Limit queued responses (including original files) as well as open connections.
        todo = list(items)
        for offset in range(0, len(todo), 2 * _WORKERS):
            batch = todo[offset:offset + 2 * _WORKERS]
            for item, result in zip(batch, self.pool.map(get, batch)):
                if isinstance(result, (CanvasError, UseCaseError)):
                    yield item, None, result
                elif result is not None:
                    yield item, result, None

    def optional_list(self, key, fetch, *, saved):
        # Negative cache only empty optional directories. Never hide a previously saved item.
        with _lock:
            previous = _denied.get(key)
        if previous and not self.full and not saved and monotonic() < previous[0]:
            raise CanvasError(previous[1], previous[2])
        try:
            result = fetch()
        except CanvasError as exc:
            if exc.status_code in (403, 404, 410):
                with _lock:
                    _denied[key] = (monotonic() + 180, exc.status_code, str(exc))
            raise
        with _lock:
            _denied.pop(key, None)
        return result
