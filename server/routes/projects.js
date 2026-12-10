const router = require('express').Router();
const db = require('../db');
const T = require('../lib/tasks');
const { bad, illegal, notFound } = require('../lib/errors');
const { requireManager } = require('../lib/auth');

const KEY_RE = /^[A-Z][A-Z0-9]{1,9}$/;

function getProject(user, id) {
  const p = db.prepare('SELECT p.*, u.name AS owner_name FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ?').get(id);
  if (!p || (!T.isManager(user) && !T.isMember(user.id, p.id))) throw notFound('Project not found.');
  return p;
}
const members = (id) => db.prepare(`SELECT u.id, u.name, u.email FROM project_members m JOIN users u ON u.id = m.user_id
  WHERE m.project_id = ? ORDER BY u.name`).all(id);
const shape = (p) => ({
  id: p.id, key: p.key, name: p.name, description: p.description, ownerId: p.owner_id, ownerName: p.owner_name,
  archived: !!p.archived_at, createdAt: p.created_at,
});
const cleanName = (v) => {
  if (typeof v !== 'string' || !v.trim()) throw bad('Name is required.');
  if (v.trim().length > 120) throw bad('Name must be 120 characters or fewer.');
  return v.trim();
};
const cleanDescription = (v) => {
  if (v == null) return '';
  if (typeof v !== 'string' || v.length > 5000) throw bad('Description must be text of at most 5,000 characters.');
  return v;
};
function assertUser(id) {
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(id));
  if (!u) throw bad('Owner must be an existing user.');
  return u.id;
}

router.get('/', (req, res) => {
  const mgr = T.isManager(req.user);
  const archived = req.query.archived === '1';
  const rows = db.prepare(`SELECT p.*, u.name AS owner_name,
      (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.status <> 'done') AS open_tasks,
      (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL) AS total_tasks,
      (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS member_count
    FROM projects p JOIN users u ON u.id = p.owner_id
    WHERE p.archived_at IS ${archived ? 'NOT' : ''} NULL
      AND (${mgr ? '1=1' : 'p.id IN (SELECT project_id FROM project_members WHERE user_id = ?)'})
    ORDER BY p.name`).all(...(mgr ? [] : [req.user.id]));
  res.json({ items: rows.map((p) => ({ ...shape(p), openTasks: p.open_tasks, totalTasks: p.total_tasks, memberCount: p.member_count })) });
});

router.post('/', requireManager, (req, res) => {
  const b = req.body || {};
  const key = String(b.key || '').trim().toUpperCase();
  if (!KEY_RE.test(key)) throw bad('Key must be 2–10 characters: a letter followed by letters or digits (e.g. WEB).');
  const name = cleanName(b.name);
  const description = cleanDescription(b.description);
  const owner = assertUser(b.ownerId);
  if (db.prepare('SELECT 1 FROM projects WHERE key = ?').get(key)) throw illegal(`The key ${key} is already used by another project.`);
  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO projects (key, name, description, owner_id) VALUES (?,?,?,?)').run(key, name, description, owner);
    db.prepare('INSERT INTO project_members (project_id, user_id) VALUES (?,?)').run(lastInsertRowid, owner);
    return lastInsertRowid;
  })();
  res.status(201).json({ project: shape(getProject(req.user, id)), members: members(id) });
});

router.get('/:id', (req, res) => {
  const p = getProject(req.user, Number(req.params.id));
  res.json({ project: shape(p), members: members(p.id) });
});

// The key is deliberately immutable: task keys like WEB-12 are quoted in chats and docs.
router.patch('/:id', requireManager, (req, res) => {
  const p = getProject(req.user, Number(req.params.id));
  const b = req.body || {};
  if ('key' in b && String(b.key).toUpperCase() !== p.key) throw illegal('A project key cannot be changed after creation.');
  const name = 'name' in b ? cleanName(b.name) : p.name;
  const description = 'description' in b ? cleanDescription(b.description) : p.description;
  const owner = 'ownerId' in b ? assertUser(b.ownerId) : p.owner_id;
  db.transaction(() => {
    db.prepare('UPDATE projects SET name=?, description=?, owner_id=? WHERE id=?').run(name, description, owner, p.id);
    db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?,?)').run(p.id, owner);
  })();
  res.json({ project: shape(getProject(req.user, p.id)), members: members(p.id) });
});

router.post('/:id/archive', requireManager, (req, res) => {
  const p = getProject(req.user, Number(req.params.id));
  db.prepare("UPDATE projects SET archived_at = COALESCE(archived_at, datetime('now')) WHERE id = ?").run(p.id);
  res.json({ project: shape(getProject(req.user, p.id)) });
});
router.post('/:id/restore', requireManager, (req, res) => {
  const p = getProject(req.user, Number(req.params.id));
  db.prepare('UPDATE projects SET archived_at = NULL WHERE id = ?').run(p.id);
  res.json({ project: shape(getProject(req.user, p.id)) });
});

// Replace the member list. Removed people are unassigned from every task in the project,
// each unassignment recorded on that task's timeline.
router.put('/:id/members', requireManager, (req, res) => {
  const p = getProject(req.user, Number(req.params.id));
  if (p.archived_at) throw illegal('This project is archived. Restore it before changing its members.');
  if (!Array.isArray(req.body?.userIds)) throw bad('userIds must be an array.');
  const want = new Set(req.body.userIds.map(Number));
  want.add(p.owner_id); // the owner is always a member
  [...want].forEach((id) => { if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) throw bad(`User ${id} does not exist.`); });

  const unassigned = db.transaction(() => {
    const have = db.prepare('SELECT user_id FROM project_members WHERE project_id=?').all(p.id).map((r) => r.user_id);
    let count = 0;
    for (const uid of have.filter((id) => !want.has(id))) {
      db.prepare('DELETE FROM project_members WHERE project_id=? AND user_id=?').run(p.id, uid);
      const tasks = db.prepare(`SELECT t.id FROM tasks t JOIN task_assignees a ON a.task_id=t.id
        WHERE t.project_id=? AND a.user_id=?`).all(p.id, uid);
      tasks.forEach((t) => { T.removeAssignee(t, uid, req.user); count++; });
    }
    [...want].filter((id) => !have.includes(id)).forEach((uid) =>
      db.prepare('INSERT INTO project_members (project_id, user_id) VALUES (?,?)').run(p.id, uid));
    return count;
  })();
  res.json({ members: members(p.id), unassignedTasks: unassigned });
});

// Creating a task lives under its project: POST /api/projects/:id/tasks
router.post('/:id/tasks', (req, res) => {
  const id = T.createTask(req.user, Number(req.params.id), req.body || {});
  res.status(201).json({ task: T.serialize(T.loadTask(req.user, id)) });
});

module.exports = router;
