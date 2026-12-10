// Task domain logic. Every mutation goes through here so that single edits and bulk
// actions share exactly the same rules and write exactly the same timeline events.
const db = require('../db');
const { bad, forbidden, notFound, illegal } = require('./errors');

const STATUSES = ['backlog', 'in_progress', 'in_review', 'done', 'blocked'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const LABEL = { backlog: 'Backlog', in_progress: 'In Progress', in_review: 'In Review', done: 'Done', blocked: 'Blocked' };

// The whole lifecycle in one table. "blocked" is special: it returns to blocked_from.
const FLOW = {
  backlog: ['in_progress'],
  in_progress: ['in_review', 'blocked'],
  in_review: ['done', 'blocked'],
  done: ['in_progress'], // reopen
};

const TASK_SQL = `SELECT t.*, p.key AS project_key, p.name AS project_name, p.archived_at AS project_archived
                  FROM tasks t JOIN projects p ON p.id = t.project_id`;

const isManager = (u) => u.role === 'manager';
const isMember = (userId, projectId) =>
  !!db.prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?').get(projectId, userId);
const taskKey = (t) => `${t.project_key}-${t.number}`;

// SQL fragment limiting a query to projects the viewer may see.
function visibility(user, alias = 't') {
  if (isManager(user)) return { sql: '1=1', params: [] };
  return { sql: `${alias}.project_id IN (SELECT project_id FROM project_members WHERE user_id = ?)`, params: [user.id] };
}

function logEvent(taskId, actorId, type, o = {}) {
  db.prepare(`INSERT INTO task_events (task_id, actor_id, type, field, old_value, new_value, body)
              VALUES (?,?,?,?,?,?,?)`)
    .run(taskId, actorId, type, o.field ?? null, o.old ?? null, o.new ?? null, o.body ?? null);
}
const touch = (id) => db.prepare("UPDATE tasks SET updated_at = datetime('now') WHERE id = ?").run(id);

// ---------- validation ----------
function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function cleanDue(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !validDate(v)) throw bad('Due date must be a real date formatted YYYY-MM-DD.');
  return v;
}
function cleanTitle(v) {
  if (typeof v !== 'string' || !v.trim()) throw bad('Title is required.');
  if (v.trim().length > 200) throw bad('Title must be 200 characters or fewer.');
  return v.trim();
}
function cleanDesc(v) {
  if (v == null) return '';
  if (typeof v !== 'string') throw bad('Description must be text.');
  if (v.length > 10000) throw bad('Description must be 10,000 characters or fewer.');
  return v;
}
function cleanPriority(v) {
  if (!PRIORITIES.includes(v)) throw bad(`Priority must be one of: ${PRIORITIES.join(', ')}.`);
  return v;
}

// ---------- loading + authorisation ----------
// Non-members get 404 (not 403) so the existence of other projects is not leaked.
function loadTask(user, id, { write = false } = {}) {
  const t = db.prepare(`${TASK_SQL} WHERE t.id = ? AND t.deleted_at IS NULL`).get(id);
  if (!t || (!isManager(user) && !isMember(user.id, t.project_id))) throw notFound('Task not found.');
  if (write && t.project_archived) throw illegal('This project is archived. Restore it before changing its tasks.');
  return t;
}

// ---------- lifecycle ----------
function unfinishedBlockers(taskId) {
  return db.prepare(`SELECT p.key || '-' || b.number AS key FROM task_blockers tb
    JOIN tasks b ON b.id = tb.blocker_id JOIN projects p ON p.id = b.project_id
    WHERE tb.task_id = ? AND b.status <> 'done' AND b.deleted_at IS NULL`).all(taskId).map((r) => r.key);
}
const legalTargets = (t) => (t.status === 'blocked' ? [t.blocked_from] : FLOW[t.status] || []);

// Returns a human-readable reason if the move is illegal, otherwise null.
function transitionError(t, to) {
  if (!STATUSES.includes(to)) return `"${to}" is not a valid status.`;
  if (to === t.status) return `Task is already ${LABEL[t.status]}.`;
  const legal = legalTargets(t);
  if (!legal.includes(to)) {
    const hint = t.status === 'blocked'
      ? `A blocked task can only be unblocked back to ${LABEL[t.blocked_from]}.`
      : `From ${LABEL[t.status]} the only allowed move(s): ${legal.map((s) => LABEL[s]).join(', ')}.`;
    return `Cannot move from ${LABEL[t.status]} to ${LABEL[to]}. ${hint}`;
  }
  if (to === 'done') {
    const open = unfinishedBlockers(t.id);
    if (open.length) return `Cannot move to Done while blocking task(s) are unfinished: ${open.join(', ')}.`;
  }
  return null;
}

function applyStatus(t, to, actor) {
  const err = transitionError(t, to);
  if (err) throw illegal(err);
  const blockedFrom = to === 'blocked' ? t.status : null;
  db.prepare("UPDATE tasks SET status=?, blocked_from=?, updated_at=datetime('now') WHERE id=?").run(to, blockedFrom, t.id);
  logEvent(t.id, actor.id, 'field_change', { field: 'status', old: t.status, new: to });
}

// ---------- assignment ----------
function assertProjectMember(userId, projectId) {
  const u = db.prepare('SELECT name FROM users WHERE id = ?').get(userId);
  if (!u) throw bad(`User ${userId} does not exist.`);
  if (!isMember(userId, projectId)) throw illegal(`${u.name} is not a member of this project, so they cannot be assigned to its tasks.`);
  return u;
}
function addAssignee(t, userId, actor) {
  const u = assertProjectMember(userId, t.project_id);
  const r = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?,?)').run(t.id, userId);
  if (r.changes) { logEvent(t.id, actor.id, 'assigned', { field: 'assignee', new: u.name }); touch(t.id); }
  return r.changes > 0;
}
function removeAssignee(t, userId, actor) {
  const u = db.prepare('SELECT name FROM users WHERE id = ?').get(userId);
  const r = db.prepare('DELETE FROM task_assignees WHERE task_id=? AND user_id=?').run(t.id, userId);
  if (r.changes) { logEvent(t.id, actor.id, 'unassigned', { field: 'assignee', old: u?.name }); touch(t.id); }
  return r.changes > 0;
}
function setAssignees(t, ids, actor) {
  if (!Array.isArray(ids)) throw bad('assigneeIds must be an array.');
  const want = new Set(ids.map(Number));
  ids.forEach((id) => assertProjectMember(Number(id), t.project_id)); // validate everything before changing anything
  const have = db.prepare('SELECT user_id FROM task_assignees WHERE task_id=?').all(t.id).map((r) => r.user_id);
  have.filter((id) => !want.has(id)).forEach((id) => removeAssignee(t, id, actor));
  [...want].filter((id) => !have.includes(id)).forEach((id) => addAssignee(t, id, actor));
}

// ---------- blockers ----------
// Would making `blockerId` block `taskId` create a loop (A blocks B blocks ... blocks A)?
function wouldCycle(taskId, blockerId) {
  const next = db.prepare('SELECT blocker_id FROM task_blockers WHERE task_id = ?');
  const seen = new Set();
  const stack = [blockerId];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    next.all(cur).forEach((r) => stack.push(r.blocker_id));
  }
  return false;
}
const keysOf = (ids) => db.prepare(`SELECT p.key || '-' || t.number AS key FROM tasks t JOIN projects p ON p.id=t.project_id
  WHERE t.id IN (${ids.map(() => '?').join(',') || 'NULL'}) ORDER BY t.id`).all(...ids).map((r) => r.key).join(', ');

function setBlockers(t, ids, actor) {
  if (!Array.isArray(ids)) throw bad('blockerIds must be an array.');
  const want = [...new Set(ids.map(Number))];
  for (const id of want) {
    if (id === t.id) throw illegal('A task cannot block itself.');
    const b = db.prepare('SELECT project_id, number FROM tasks WHERE id=? AND deleted_at IS NULL').get(id);
    if (!b) throw bad(`Blocking task ${id} does not exist.`);
    if (b.project_id !== t.project_id) throw illegal('Blocking tasks must be in the same project.');
    if (wouldCycle(t.id, id)) throw illegal('That would create a circular dependency (the task would end up blocking itself).');
  }
  const have = db.prepare('SELECT blocker_id FROM task_blockers WHERE task_id=?').all(t.id).map((r) => r.blocker_id);
  if (have.length === want.length && want.every((i) => have.includes(i))) return;
  db.prepare('DELETE FROM task_blockers WHERE task_id=?').run(t.id);
  want.forEach((id) => db.prepare('INSERT INTO task_blockers (task_id, blocker_id) VALUES (?,?)').run(t.id, id));
  logEvent(t.id, actor.id, 'field_change', { field: 'blockers', old: keysOf(have), new: keysOf(want) });
  touch(t.id);
}

// ---------- create / update / delete ----------
function createTask(actor, projectId, input) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!p || (!isManager(actor) && !isMember(actor.id, projectId))) throw notFound('Project not found.');
  if (p.archived_at) throw illegal('This project is archived. Restore it before adding tasks.');
  const title = cleanTitle(input.title);
  const description = cleanDesc(input.description);
  const priority = cleanPriority(input.priority ?? 'medium');
  const due = cleanDue(input.dueDate);
  const assignees = input.assigneeIds ?? [];
  if (!Array.isArray(assignees)) throw bad('assigneeIds must be an array.');

  const id = db.transaction(() => {
    const number = p.next_number;
    db.prepare('UPDATE projects SET next_number = next_number + 1 WHERE id = ?').run(projectId);
    const { lastInsertRowid } = db.prepare(`INSERT INTO tasks (project_id, number, title, description, priority, due_date, created_by)
      VALUES (?,?,?,?,?,?,?)`).run(projectId, number, title, description, priority, due, actor.id);
    logEvent(lastInsertRowid, actor.id, 'created', { new: title });
    const t = loadTask(actor, lastInsertRowid);
    assignees.forEach((uid) => addAssignee(t, Number(uid), actor));
    if (input.blockerIds?.length) setBlockers(t, input.blockerIds, actor);
    return lastInsertRowid;
  })();
  return id;
}

function updateTask(actor, id, patch) {
  return db.transaction(() => {
    const t = loadTask(actor, id, { write: true });
    const changes = {};
    if ('title' in patch) changes.title = cleanTitle(patch.title);
    if ('description' in patch) changes.description = cleanDesc(patch.description);
    if ('priority' in patch) changes.priority = cleanPriority(patch.priority);
    if ('dueDate' in patch) changes.due_date = cleanDue(patch.dueDate);
    for (const [field, value] of Object.entries(changes)) {
      if (value === t[field]) continue;
      db.prepare(`UPDATE tasks SET ${field} = ? WHERE id = ?`).run(value, id); // field is from the fixed list above
      logEvent(id, actor.id, 'field_change', { field, old: t[field], new: value });
      touch(id);
    }
    if ('blockerIds' in patch) setBlockers(t, patch.blockerIds, actor);
    if ('assigneeIds' in patch) setAssignees(t, patch.assigneeIds, actor);
    if ('status' in patch && patch.status !== t.status) applyStatus(loadTask(actor, id, { write: true }), patch.status, actor);
  })();
}

function setDueDate(t, value, actor) {
  const due = cleanDue(value);
  if (due === t.due_date) return;
  db.prepare("UPDATE tasks SET due_date=?, updated_at=datetime('now') WHERE id=?").run(due, t.id);
  logEvent(t.id, actor.id, 'field_change', { field: 'due_date', old: t.due_date, new: due });
}

function deleteTask(actor, id) {
  if (!isManager(actor)) throw forbidden('Only managers can delete tasks.');
  db.transaction(() => {
    const t = loadTask(actor, id);
    // Soft delete: the immutable timeline keeps referencing the task.
    db.prepare("UPDATE tasks SET deleted_at = datetime('now') WHERE id = ?").run(t.id);
    db.prepare('DELETE FROM task_blockers WHERE blocker_id = ?').run(t.id);
  })();
}

function addComment(actor, id, body) {
  db.transaction(() => {
    const t = loadTask(actor, id, { write: true });
    if (typeof body !== 'string' || !body.trim()) throw bad('Comment cannot be empty.');
    if (body.length > 5000) throw bad('Comment must be 5,000 characters or fewer.');
    logEvent(t.id, actor.id, 'comment', { body: body.trim() });
    touch(t.id);
  })();
}

// ---------- presentation ----------
function serialize(t) {
  const assignees = db.prepare(`SELECT u.id, u.name FROM task_assignees a JOIN users u ON u.id=a.user_id
    WHERE a.task_id=? ORDER BY u.name`).all(t.id);
  const blockers = db.prepare(`SELECT b.id, p.key || '-' || b.number AS key, b.title, b.status FROM task_blockers tb
    JOIN tasks b ON b.id=tb.blocker_id JOIN projects p ON p.id=b.project_id
    WHERE tb.task_id=? AND b.deleted_at IS NULL ORDER BY b.number`).all(t.id);
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: t.id, key: taskKey(t), projectId: t.project_id, projectKey: t.project_key, projectName: t.project_name,
    projectArchived: !!t.project_archived,
    title: t.title, description: t.description, priority: t.priority, status: t.status, blockedFrom: t.blocked_from,
    dueDate: t.due_date, overdue: !!t.due_date && t.due_date < today && t.status !== 'done',
    createdAt: t.created_at, updatedAt: t.updated_at, assignees, blockers,
    allowedTransitions: legalTargets(t).filter((s) => !transitionError(t, s)),
    doneBlockedBy: t.status === 'in_review' ? unfinishedBlockers(t.id) : [],
  };
}

function timeline(actor, id) {
  loadTask(actor, id);
  return db.prepare(`SELECT e.id, e.type, e.field, e.old_value AS oldValue, e.new_value AS newValue, e.body,
      e.created_at AS createdAt, u.name AS actor FROM task_events e JOIN users u ON u.id = e.actor_id
      WHERE e.task_id = ? ORDER BY e.id`).all(id);
}

module.exports = {
  STATUSES, PRIORITIES, LABEL, TASK_SQL, isManager, isMember, visibility, loadTask, serialize, timeline,
  createTask, updateTask, deleteTask, addComment, applyStatus, transitionError, addAssignee, removeAssignee,
  setDueDate, logEvent, taskKey,
};
