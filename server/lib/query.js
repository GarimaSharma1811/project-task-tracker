// Server-side search / filter / sort / pagination for the cross-project task list.
const db = require('../db');
const T = require('./tasks');
const { bad } = require('./errors');

const SORTS = {
  due: (dir) => `t.due_date IS NULL, t.due_date ${dir}`, // tasks without a due date always sort last
  priority: (dir) => `CASE t.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END ${dir}`,
  updated: (dir) => `t.updated_at ${dir}`,
};

const esc = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function buildWhere(user, q) {
  const vis = T.visibility(user);
  const where = ['t.deleted_at IS NULL', vis.sql];
  const params = [...vis.params];

  if (q.includeArchived !== '1') where.push('p.archived_at IS NULL');
  if (q.project) { where.push('t.project_id = ?'); params.push(Number(q.project)); }
  if (q.status) {
    const list = String(q.status).split(',');
    if (list.some((s) => !T.STATUSES.includes(s))) throw bad('Unknown status filter.');
    where.push(`t.status IN (${list.map(() => '?').join(',')})`); params.push(...list);
  }
  if (q.priority) {
    const list = String(q.priority).split(',');
    if (list.some((s) => !T.PRIORITIES.includes(s))) throw bad('Unknown priority filter.');
    where.push(`t.priority IN (${list.map(() => '?').join(',')})`); params.push(...list);
  }
  if (q.assignee) {
    if (q.assignee === 'none') where.push('NOT EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id)');
    else {
      where.push('EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ?)');
      params.push(q.assignee === 'me' ? user.id : Number(q.assignee));
    }
  }
  if (q.overdue === '1') where.push("t.due_date < date('now') AND t.status <> 'done'");
  if (q.q && String(q.q).trim()) {
    where.push("(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')");
    const like = `%${esc(String(q.q).trim())}%`;
    params.push(like, like);
  }
  return { sql: where.join(' AND '), params };
}

function orderBy(q) {
  const sort = q.sort || 'updated';
  if (!SORTS[sort]) throw bad(`sort must be one of: ${Object.keys(SORTS).join(', ')}.`);
  const dir = (q.order || (sort === 'due' ? 'asc' : 'desc')).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return `${SORTS[sort](dir)}, t.id DESC`;
}

function listTasks(user, q) {
  const { sql, params } = buildWhere(user, q);
  const pageSize = Math.min(Math.max(parseInt(q.pageSize, 10) || 25, 1), 100);
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const from = `FROM tasks t JOIN projects p ON p.id = t.project_id WHERE ${sql}`;
  const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params).n;
  const rows = db.prepare(`SELECT t.*, p.key AS project_key, p.name AS project_name, p.archived_at AS project_archived
    ${from} ORDER BY ${orderBy(q)} LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize);
  return { items: rows.map(T.serialize), total, page, pageSize, pages: Math.max(Math.ceil(total / pageSize), 1) };
}

// A cell starting with = + - @ would be run as a formula by Excel/Sheets; neutralise it.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function exportCsv(user, q) {
  const { sql, params } = buildWhere(user, q);
  const rows = db.prepare(`SELECT t.*, p.key AS project_key, p.name AS project_name, p.archived_at AS project_archived
    FROM tasks t JOIN projects p ON p.id = t.project_id WHERE ${sql} ORDER BY ${orderBy(q)} LIMIT 10000`).all(...params);
  const head = ['Key', 'Project', 'Title', 'Status', 'Priority', 'Due date', 'Overdue', 'Assignees', 'Created', 'Updated'];
  const lines = [head.join(',')];
  for (const r of rows) {
    const t = T.serialize(r);
    lines.push([t.key, t.projectName, t.title, T.LABEL[t.status], t.priority, t.dueDate, t.overdue ? 'yes' : 'no',
      t.assignees.map((a) => a.name).join('; '), t.createdAt, t.updatedAt].map(cell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

// Bulk: each task is processed in its own transaction, so one rejection never rolls back the rest.
function bulk(user, body) {
  const { ids, action } = body || {};
  if (!Array.isArray(ids) || !ids.length) throw bad('Select at least one task.');
  if (ids.length > 200) throw bad('You can change at most 200 tasks at once.');
  if (!action || !['status', 'assignee', 'due_date'].includes(action.type)) throw bad('action.type must be status, assignee or due_date.');
  if (action.type === 'assignee' && !['add', 'remove'].includes(action.mode)) throw bad('action.mode must be add or remove.');
  if (action.type === 'assignee' && !Number.isInteger(Number(action.userId))) throw bad('action.userId is required.');

  const results = [];
  for (const raw of [...new Set(ids.map(Number))]) {
    const res = { id: raw, key: null, ok: false, message: '' };
    try {
      db.transaction(() => {
        const t = T.loadTask(user, raw, { write: true });
        res.key = T.taskKey(t);
        if (action.type === 'status') { T.applyStatus(t, action.status, user); res.message = `Moved to ${T.LABEL[action.status]}`; }
        else if (action.type === 'due_date') { T.setDueDate(t, action.dueDate, user); res.message = action.dueDate ? `Due ${action.dueDate}` : 'Due date cleared'; }
        else {
          const u = Number(action.userId);
          const changed = action.mode === 'add' ? T.addAssignee(t, u, user) : T.removeAssignee(t, u, user);
          res.message = changed ? (action.mode === 'add' ? 'Assigned' : 'Unassigned') : (action.mode === 'add' ? 'Already assigned (no change)' : 'Was not assigned (no change)');
        }
      })();
      res.ok = true;
    } catch (e) {
      if (!e.status) throw e; // unexpected errors should surface, not be reported as a "rejection"
      res.message = e.message;
    }
    results.push(res);
  }
  const succeeded = results.filter((r) => r.ok).length;
  return { succeeded, failed: results.length - succeeded, results };
}

module.exports = { listTasks, exportCsv, bulk };
