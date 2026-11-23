import logging
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

log = logging.getLogger("ai.jobs")


class JobQueue:
    """Single worker: embedding models / GPUs are not safe to share across threads."""

    def __init__(self, keep: int = 500):
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ai-job")
        self._jobs: "OrderedDict[str, dict]" = OrderedDict()
        self._lock = threading.Lock()
        self._keep = keep

    def submit(self, label: str, fn: Callable[[], dict]) -> str:
        job_id = uuid.uuid4().hex
        with self._lock:
            self._jobs[job_id] = {"id": job_id, "label": label, "state": "queued", "createdAt": time.time()}
            while len(self._jobs) > self._keep:
                self._jobs.popitem(last=False)

        def run() -> None:
            self._set(job_id, state="running")
            try:
                self._set(job_id, state="done", result=fn())
            except Exception as error:
                log.exception("job %s failed", label)
                self._set(job_id, state="error", error=str(error)[:500])

        self._pool.submit(run)
        return job_id

    def _set(self, job_id: str, **values) -> None:
        with self._lock:
            if job_id in self._jobs:
                self._jobs[job_id].update(values)

    def get(self, job_id: str) -> dict | None:
        with self._lock:
            return dict(self._jobs[job_id]) if job_id in self._jobs else None

    def pending(self) -> int:
        with self._lock:
            return sum(1 for j in self._jobs.values() if j["state"] in ("queued", "running"))
