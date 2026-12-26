"""Finds which task reminders are due right now for each push subscription (pure logic + deduplication)."""
import datetime as dt
import json
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .models import Item, PushSent, PushSub


def is_done(task: dict, log: dict | None) -> bool:
    log = log or {}
    if log.get("s") == "skip":
        return True  # skipped -> don't nag
    kind = task.get("type")
    if kind in ("check", "yesno"):
        return log.get("s") == "done"
    if kind == "notes":
        return bool(str(log.get("n") or "").strip())
    v = log.get("v")
    if v in (None, ""):
        return False
    try:
        num = float(v)
        if kind == "rating":
            return num > 0
        target = float(task.get("target") or 0) or (100.0 if kind == "percent" else 1e-9)
        return num >= target
    except (ValueError, TypeError):
        return False


def reminder_times(task: dict) -> list[str]:
    raw = task.get("rem") or task.get("time") or ""
    if not isinstance(raw, str):
        return []
    out: list[str] = []
    for part in raw.split(","):
        s = part.strip()
        if ":" not in s:
            continue
        bits = s.split(":", 1)
        try:
            h, m = int(bits[0]), int(bits[1])
            if 0 <= h <= 23 and 0 <= m <= 59:
                out.append(f"{h:02d}:{m:02d}")
        except ValueError:
            continue
    return out


def match_window(times: list[str], local: dt.datetime, window: int) -> str | None:
    """Return the matched 'HH:MM' reminder time if local time is within [t, t + window) minutes."""
    now_min = local.hour * 60 + local.minute
    for s in times:
        try:
            h, m = s.split(":")
            t_min = int(h) * 60 + int(m)
            delta = (now_min - t_min) % 1440  # handles midnight wraparound cleanly
            if 0 <= delta < window:
                return s
        except ValueError:
            continue
    return None


def in_window(times: list[str], local: dt.datetime, window: int) -> bool:
    return match_window(times, local, window) is not None


def local_time_for_sub(sub: PushSub, now_utc: dt.datetime) -> dt.datetime:
    """Convert naive UTC datetime to the subscription's local naive datetime (DST-safe when tz_name is valid)."""
    utc_aware = now_utc.replace(tzinfo=dt.timezone.utc) if now_utc.tzinfo is None else now_utc
    if sub.tz_name:
        try:
            return utc_aware.astimezone(ZoneInfo(sub.tz_name)).replace(tzinfo=None)
        except (ZoneInfoNotFoundError, ValueError, KeyError):
            pass
    return utc_aware.replace(tzinfo=None) - dt.timedelta(minutes=int(sub.tz_offset or 0))


def _already_sent(db: Session, sub_id: int, item_key: str, task_id: str, day: str, sched_time: str) -> bool:
    return (
        db.scalar(
            select(PushSent.id).where(
                PushSent.sub_id == sub_id,
                PushSent.item_key == item_key,
                PushSent.task_id == task_id,
                PushSent.day == day,
                PushSent.sched_time == sched_time,
            )
        )
        is not None
    )


def record_sent(db: Session, dedup_key: tuple[int, str, str, str, str]) -> None:
    sub_id, item_key, task_id, day, sched_time = dedup_key
    db.add(
        PushSent(
            sub_id=sub_id,
            item_key=item_key,
            task_id=task_id,
            day=day,
            sched_time=sched_time,
        )
    )


def prune_sent(db: Session, now_utc: dt.datetime, keep_days: int = 7) -> int:
    cutoff_day = (now_utc - dt.timedelta(days=keep_days)).date().isoformat()
    res = db.execute(delete(PushSent).where(PushSent.day < cutoff_day))
    return res.rowcount or 0


def _parse_iso_date(s: str | None) -> dt.date | None:
    if not s or not isinstance(s, str):
        return None
    try:
        return dt.date.fromisoformat(s[:10])
    except ValueError:
        return None


def is_task_due(c: dict, t: dict, day: str) -> bool:
    """Return True if challenge task `t` is due on ISO date `day` (supports daily, alternate, interval, weekdays, custom)."""
    target = _parse_iso_date(day)
    if target is None:
        return False
    c_start = c.get("start") or ""
    c_end = c.get("end") or "9999-12-31"
    if (c_start and day < c_start) or (c_end and day > c_end):
        return False
    if (t.get("off") and day >= t["off"]) or (t.get("from") or "") > day:
        return False

    wd = (target.weekday() + 1) % 7  # JS getDay(): Sunday = 0
    recur = t.get("recur")
    if isinstance(recur, dict) and recur.get("type"):
        rtype = recur.get("type")
        anchor = _parse_iso_date(recur.get("anchor") or t.get("from") or c_start) or target
        delta_days = (target - anchor).days
        if delta_days < 0:
            return False
        if rtype == "once":
            return day == (recur.get("date") or anchor.isoformat())
        if rtype == "daily":
            return True
        if rtype == "alternate":
            return delta_days % 2 == 0
        if rtype == "interval":
            every = max(1, int(recur.get("every") or 1))
            return delta_days % every == 0
        if rtype == "weekdays":
            days = recur.get("days") if isinstance(recur.get("days"), list) else (t.get("days") or [])
            return not (len(days) > wd and days[wd] is False)
        if rtype == "monthly":
            dom = int(recur.get("dayOfMonth") or anchor.day)
            return target.day == dom
        if rtype == "custom":
            every = max(1, int(recur.get("every") or 1))
            unit = recur.get("unit") or "day"
            if unit == "week":
                days = recur.get("days") if isinstance(recur.get("days"), list) else (t.get("days") or [])
                if len(days) > wd and days[wd] is False:
                    return False
                anchor_mon = anchor - dt.timedelta(days=anchor.weekday())
                target_mon = target - dt.timedelta(days=target.weekday())
                return ((target_mon - anchor_mon).days // 7) % every == 0
            return delta_days % every == 0

    days = t.get("days") or []
    if len(days) > wd and days[wd] is False:
        return False
    return True


def is_personal_due(ev: dict, day: str) -> bool:
    """Return True if a personal planner activity `ev` occurs on ISO date `day`."""
    target = _parse_iso_date(day)
    if target is None:
        return False
    ov = (ev.get("overrides") or {}).get(day)
    if isinstance(ov, dict) and ov.get("hidden"):
        return False
    rule = ev.get("rule") if isinstance(ev.get("rule"), dict) else {}
    rtype = rule.get("type") or "daily"
    r_start = rule.get("date") or ""
    r_end = rule.get("endDate") or ""
    if r_start and day < r_start:
        return False
    if r_end and day > r_end:
        return False
    if rtype == "once":
        return day == r_start
    anchor = _parse_iso_date(r_start) or target
    delta = (target - anchor).days
    wd = (target.weekday() + 1) % 7
    if rtype == "daily":
        return True
    if rtype == "alternate":
        return delta >= 0 and delta % 2 == 0
    if rtype == "interval":
        every = max(1, int(rule.get("interval") or rule.get("every") or 2))
        return delta >= 0 and delta % every == 0
    if rtype == "weekdays":
        days = rule.get("days") or []
        return not (len(days) > wd and days[wd] is False)
    return True


def due(
    db: Session,
    now_utc: dt.datetime,
    window: int,
    include_dedup: bool = False,
):
    """Return due reminders. By default yields (sub, payload) for compatibility;
    pass include_dedup=True to get (sub, payload, dedup_key)."""
    out = []
    subs = db.scalars(select(PushSub)).all()
    rows_cache: dict[int, list[Item]] = {}
    planner_cache: dict[int, list[Item]] = {}

    for sub in subs:
        local = local_time_for_sub(sub, now_utc)
        day = local.date().isoformat()
        now_min = local.hour * 60 + local.minute

        if sub.user_id not in rows_cache:
            rows_cache[sub.user_id] = db.scalars(
                select(Item).where(
                    Item.user_id == sub.user_id,
                    Item.kind == "challenge",
                    Item.deleted == False,  # noqa: E712
                )
            ).all()
        if sub.user_id not in planner_cache:
            planner_cache[sub.user_id] = db.scalars(
                select(Item).where(
                    Item.user_id == sub.user_id,
                    Item.kind == "planner",
                    Item.deleted == False,  # noqa: E712
                )
            ).all()

        # Index active challenges & track which (challenge_id, task_id, matched_time) reminders are already queued
        # so planner-level reminders never send duplicate notifications for the same challenge task.
        active_challenges: dict[str, dict] = {}
        queued_ch_rems: set[tuple[str, str, str]] = set()

        for row in rows_cache[sub.user_id]:
            try:
                c = json.loads(row.data)
            except Exception:
                continue
            if not isinstance(c, dict):
                continue
            if c.get("status") != "active":
                continue
            start, end = c.get("start") or "", c.get("end") or "9999-12-31"
            if not (start <= day <= end):
                continue
            active_challenges[row.key] = c

            logs_for_day = (c.get("logs") or {}).get(day) or {}
            for t in c.get("tasks") or []:
                if not isinstance(t, dict) or not t.get("remOn"):
                    continue
                tid = str(t.get("id") or "")
                if not tid:
                    continue
                if not is_task_due(c, t, day):
                    continue
                if is_done(t, logs_for_day.get(tid) if isinstance(logs_for_day, dict) else None):
                    continue

                matched = match_window(reminder_times(t), local, window)
                if not matched:
                    continue
                # If the match wrapped past midnight (e.g. 23:58 checked at 00:02), attribute to prior day.
                h, m = matched.split(":")
                rem_day = (local.date() - dt.timedelta(days=1)).isoformat() if (int(h) * 60 + int(m)) > now_min else day

                queued_ch_rems.add((row.key, tid, matched))
                if _already_sent(db, sub.id, row.key, tid, rem_day, matched):
                    continue

                payload = {
                    "title": str(t.get("name") or "Reminder"),
                    "body": str(c.get("name") or "My Challenges"),
                    "tag": f"{row.key}-{tid}-{rem_day}-{matched}",
                    "url": f"./app/?challenge={row.key}",
                }
                dedup_key = (sub.id, row.key, tid, rem_day, matched)
                out.append((sub, payload, dedup_key) if include_dedup else (sub, payload))

        # Check personal planner routines and date-specific planner schedule reminders
        for prow in planner_cache[sub.user_id]:
            try:
                doc = json.loads(prow.data)
            except Exception:
                continue
            if not isinstance(doc, dict):
                continue

            if prow.key.startswith("ev_"):
                if not is_personal_due(doc, day):
                    continue
                if (doc.get("doneDates") or {}).get(day):
                    continue
                ov = (doc.get("overrides") or {}).get(day)
                eff = {**doc, **ov} if isinstance(ov, dict) else doc
                if not eff.get("remOn"):
                    continue
                times = reminder_times({"rem": eff.get("rem") or "", "time": eff.get("start") or ""})
                matched = match_window(times, local, window)
                if not matched:
                    continue
                h, m = matched.split(":")
                rem_day = (local.date() - dt.timedelta(days=1)).isoformat() if (int(h) * 60 + int(m)) > now_min else day
                if _already_sent(db, sub.id, prow.key, "ev", rem_day, matched):
                    continue
                payload = {
                    "title": str(eff.get("title") or "Planned Activity"),
                    "body": str(eff.get("cat") or "Daily Planner"),
                    "tag": f"{prow.key}-{rem_day}-{matched}",
                    "url": f"./app/?planner={rem_day}",
                }
                dedup_key = (sub.id, prow.key, "ev", rem_day, matched)
                out.append((sub, payload, dedup_key) if include_dedup else (sub, payload))

            elif prow.key == f"day_{day}":
                entries = doc.get("entries") or {}
                if not isinstance(entries, dict):
                    continue
                for ekey, entry in entries.items():
                    if not isinstance(entry, dict) or entry.get("hidden") or not entry.get("remOn"):
                        continue
                    cid = str(entry.get("cid") or "")
                    tid = str(entry.get("tid") or "")
                    c = active_challenges.get(cid)
                    if not c:
                        continue
                    task = next((x for x in (c.get("tasks") or []) if isinstance(x, dict) and str(x.get("id") or "") == tid), None)
                    if not task or not is_task_due(c, task, day):
                        continue
                    logs_for_day = (c.get("logs") or {}).get(day) or {}
                    if is_done(task, logs_for_day.get(tid) if isinstance(logs_for_day, dict) else None):
                        continue
                    times = reminder_times({"rem": entry.get("rem") or "", "time": entry.get("start") or ""})
                    matched = match_window(times, local, window)
                    if not matched:
                        continue
                    # Never duplicate if the challenge task itself already triggered a reminder at this time
                    if (cid, tid, matched) in queued_ch_rems:
                        continue
                    h, m = matched.split(":")
                    rem_day = (local.date() - dt.timedelta(days=1)).isoformat() if (int(h) * 60 + int(m)) > now_min else day
                    if _already_sent(db, sub.id, cid, tid, rem_day, matched):
                        continue
                    queued_ch_rems.add((cid, tid, matched))
                    payload = {
                        "title": str(task.get("name") or "Reminder"),
                        "body": str(c.get("name") or "My Challenges"),
                        "tag": f"{cid}-{tid}-{rem_day}-{matched}",
                        "url": f"./app/?planner={rem_day}",
                    }
                    dedup_key = (sub.id, cid, tid, rem_day, matched)
                    out.append((sub, payload, dedup_key) if include_dedup else (sub, payload))

    return out
