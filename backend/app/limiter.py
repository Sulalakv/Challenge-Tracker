"""Small in-memory sliding-window rate limiter (fine for one instance; use Redis if you scale out)."""
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_hits: dict[str, deque] = defaultdict(deque)


def client_ip(req: Request) -> str:
    fwd = req.headers.get("x-forwarded-for")  # Render/Cloudflare sit behind a proxy
    return fwd.split(",")[0].strip() if fwd else (req.client.host if req.client else "unknown")


def hit(key: str, limit: int, window: int) -> None:
    now, q = time.time(), _hits[key]
    while q and q[0] <= now - window:
        q.popleft()
    if len(q) >= limit:
        retry = int(window - (now - q[0])) + 1
        raise HTTPException(429, "Too many attempts. Please try again later.", headers={"Retry-After": str(retry)})
    q.append(now)
