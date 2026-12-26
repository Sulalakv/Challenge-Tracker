-- Privacy-friendly aggregate adoption metrics for My Challenges.
-- Returns ONLY aggregate counts (no emails, names, user IDs, or personal records).
-- Compatible with PostgreSQL (Supabase SQL Editor). SQLite notes are included below each query.

-- 1. Total registered users & email-verified users
SELECT
    COUNT(*) AS total_users,
    SUM(CASE WHEN email_verified THEN 1 ELSE 0 END) AS verified_users
FROM users;

-- 2. Daily Active Users (last 24 hours UTC) — PostgreSQL
SELECT COUNT(*) AS daily_active_users
FROM users
WHERE last_active_at >= NOW() - INTERVAL '1 day';

-- SQLite equivalent:
-- SELECT COUNT(*) AS daily_active_users FROM users WHERE last_active_at >= datetime('now', '-1 day');

-- 3. Weekly Active Users (last 7 days UTC) — PostgreSQL
SELECT COUNT(*) AS weekly_active_users
FROM users
WHERE last_active_at >= NOW() - INTERVAL '7 days';

-- SQLite equivalent:
-- SELECT COUNT(*) AS weekly_active_users FROM users WHERE last_active_at >= datetime('now', '-7 days');

-- 4. Total challenges created (excluding deleted tombstones)
SELECT COUNT(*) AS total_challenges
FROM items
WHERE kind = 'challenge' AND deleted = FALSE;

-- 5. Total completed challenges — PostgreSQL
SELECT COUNT(*) AS completed_challenges
FROM items
WHERE kind = 'challenge'
  AND deleted = FALSE
  AND (data::jsonb ->> 'status') = 'completed';

-- SQLite equivalent:
-- SELECT COUNT(*) AS completed_challenges FROM items WHERE kind = 'challenge' AND deleted = 0 AND json_extract(data, '$.status') = 'completed';

-- 6. Total completed to-do items — PostgreSQL
SELECT COUNT(*) AS completed_todo_items
FROM items,
     jsonb_array_elements(COALESCE(data::jsonb -> 'items', '[]'::jsonb)) AS t
WHERE items.kind = 'todo'
  AND items.deleted = FALSE
  AND (t ->> 's') = 'done';

-- 7. Total completed challenge task log entries (check/yesno 'done' entries) — PostgreSQL
-- Note: For exact counts across all 8 tracking types (including numeric targets, duration, notes, ratings),
-- prefer the protected API endpoint: GET /api/admin/metrics (Header: X-Admin-Token: <ADMIN_TOKEN>).
SELECT COUNT(*) AS completed_check_task_logs
FROM items,
     jsonb_each(COALESCE(data::jsonb -> 'logs', '{}'::jsonb)) AS day_entry,
     jsonb_each(CASE WHEN jsonb_typeof(day_entry.value) = 'object' THEN day_entry.value ELSE '{}'::jsonb END) AS task_entry
WHERE items.kind = 'challenge'
  AND items.deleted = FALSE
  AND (task_entry.value ->> 's') = 'done';

-- 8. Active push subscriptions (count only, no endpoints or keys)
SELECT COUNT(*) AS active_push_subscriptions
FROM push_subs;

-- 9. Applied database migrations
SELECT version, applied_at
FROM schema_migrations
ORDER BY applied_at;
