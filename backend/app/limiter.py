"""Bounded, thread-safe in-memory sliding-window rate limiter.
Suitable for a single-instance free-tier deployment; swap for Redis when scaling horizontally."""
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)
_last_prune = 0.0
_MAX_KEYS = 10_000


def client_ip(req: Request) -> str:
    fwd = req.headers.get("x-forwarded-for")  # Render/Cloudflare sit behind a proxy
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return (req.client.host if req.client else "unknown")[:64]


def _prune(now: float) -> None:
    global _last_prune
    if now - _last_prune < 60 and len(_hits) < _MAX_KEYS:
        return
    _last_prune = now
    stale = [k for k, q in _hits.items() if not q or q[-1] <= now - 7200]
    for k in stale:
        _hits.pop(k, None)
    if len(_hits) > _MAX_KEYS:
        # Evict oldest buckets first so memory remains bounded under abuse
        for k, _ in sorted(_hits.items(), key=lambda kv: kv[1][-1] if kv[1] else 0)[: len(_hits) - _MAX_KEYS // 2]:
            _hits.pop(k, None)


def hit(key: str, limit: int, window: int) -> None:
    now = time.time()
    with _lock:
        _prune(now)
        q = _hits[key]
        while q and q[0] <= now - window:
            q.popleft()
        if len(q) >= limit:
            retry = int(window - (now - q[0])) + 1
            raise HTTPException(
                429,
                "Too many attempts. Please try again later.",
                headers={"Retry-After": str(max(1, retry))},
            )
        q.append(now)


def reset() -> None:
    """Clear all buckets (used by automated tests)."""
    with _lock:
        _hits.clear()
