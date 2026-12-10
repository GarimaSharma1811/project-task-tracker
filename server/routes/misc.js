const router = require('express').Router();
const db = require('../db');
const T = require('../lib/tasks');
const { forbidden } = require('../lib/errors');

router.get('/users', (req, res) => {
  res.json({ items: db.prepare('SELECT id, name, email, role FROM users ORDER BY name').all() });
});

// ---------- dashboard ----------
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

router.get('/dashboard', (req, res) => {
  const vis = T.visibility(req.user);
  const base = `FROM tasks t JOIN projects p ON p.id = t.project_id
                WHERE t.deleted_at IS NULL AND p.archived_at IS NULL AND ${vis.sql}`;
  const count = (extra = '') => db.prepare(`SELECT COUNT(*) AS n ${base} ${extra}`).get(...vis.params).n;
  const weekStart = "date('now','weekday 0','-6 days')"; // Monday of the current week

  const completedThisWeek = db.prepare(`SELECT COUNT(DISTINCT e.task_id) AS n
    FROM task_events e JOIN tasks t ON t.id = e.task_id JOIN projects p ON p.id = t.project_id
    WHERE e.field='status' AND e.new_value='done' AND date(e.created_at) >= ${weekStart}
      AND t.deleted_at IS NULL AND p.archived_at IS NULL AND ${vis.sql}`).get(...vis.params).n;

  const byStatus = Object.fromEntries(T.STATUSES.map((s) => [s, 0]));
  db.prepare(`SELECT t.status, COUNT(*) AS n ${base} GROUP BY t.status`).all(...vis.params).forEach((r) => { byStatus[r.status] = r.n; });

  const byAssignee = db.prepare(`SELECT u.id AS userId, u.name, COUNT(*) AS open
    FROM task_assignees a JOIN users u ON u.id = a.user_id JOIN tasks t ON t.id = a.task_id JOIN projects p ON p.id = t.project_id
    WHERE t.deleted_at IS NULL AND p.archived_at IS NULL AND t.status <> 'done' AND ${vis.sql}
    GROUP BY u.id ORDER BY open DESC, u.name`).all(...vis.params);
  const unassigned = count(`AND t.status <> 'done' AND NOT EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id)`);

  // Completions per week for the last 8 weeks, taken from the timeline (so a task finished,
  // reopened and finished again counts twice — it was finished twice).
  const monday = db.prepare(`SELECT ${weekStart} AS d`).get().d;
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(monday, -7 * (7 - i)));
  const found = Object.fromEntries(db.prepare(`SELECT date(e.created_at, 'weekday 0', '-6 days') AS week, COUNT(*) AS n
    FROM task_events e JOIN tasks t ON t.id = e.task_id JOIN projects p ON p.id = t.project_id
    WHERE e.field='status' AND e.new_value='done' AND date(e.created_at) >= ?
      AND t.deleted_at IS NULL AND p.archived_at IS NULL AND ${vis.sql}
    GROUP BY week`).all(weeks[0], ...vis.params).map((r) => [r.week, r.n]));

  res.json({
    open: count("AND t.status <> 'done'"),
    overdue: count("AND t.due_date < date('now') AND t.status <> 'done'"),
    dueThisWeek: count("AND t.due_date >= date('now') AND t.due_date <= date('now','weekday 0') AND t.status <> 'done'"),
    completedThisWeek,
    byStatus, byAssignee, unassigned,
    completionsByWeek: weeks.map((w) => ({ weekStart: w, completed: found[w] || 0 })),
  });
});

// ---------- overdue alerts ----------
// An alert = a task assigned to me, past due, not done, in a live project, and not dismissed
// *for its current due date*. Changing the due date invalidates the dismissal automatically.
router.get('/alerts', (req, res) => {
  const rows = db.prepare(`${T.TASK_SQL}
    JOIN task_assignees a ON a.task_id = t.id AND a.user_id = ?
    WHERE t.deleted_at IS NULL AND p.archived_at IS NULL AND t.status <> 'done' AND t.due_date < date('now')
      AND NOT EXISTS (SELECT 1 FROM alert_dismissals d WHERE d.user_id = ? AND d.task_id = t.id AND d.due_date = t.due_date)
    ORDER BY t.due_date, t.id`).all(req.user.id, req.user.id);
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const items = rows.map((r) => ({ ...T.serialize(r), daysOverdue: Math.round((today - Date.parse(r.due_date)) / 864e5) }));
  res.json({ items, count: items.length });
});

router.post('/alerts/:taskId/dismiss', (req, res) => {
  const t = T.loadTask(req.user, Number(req.params.taskId));
  const assigned = db.prepare('SELECT 1 FROM task_assignees WHERE task_id=? AND user_id=?').get(t.id, req.user.id);
  if (!assigned) throw forbidden('Only people assigned to a task can dismiss its alert.');
  if (t.due_date) {
    db.prepare(`INSERT INTO alert_dismissals (user_id, task_id, due_date) VALUES (?,?,?)
      ON CONFLICT(user_id, task_id) DO UPDATE SET due_date = excluded.due_date, dismissed_at = datetime('now')`)
      .run(req.user.id, t.id, t.due_date);
  }
  res.json({ ok: true });
});

module.exports = router;
