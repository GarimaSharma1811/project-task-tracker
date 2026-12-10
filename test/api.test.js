// End-to-end API tests against a real (temporary) SQLite database seeded with the demo data.
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-')), 'test.db');

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../server/db');
require('../server/seed').run();
const { createApp } = require('../server/app');

let base;
let server;
test.before(async () => { server = createApp().listen(0); await new Promise((r) => server.on('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());

async function as(email) {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Demo@1234' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : await res.text() };
  };
  return call;
}
const uid = (email) => db.prepare('SELECT id FROM users WHERE email=?').get(email).id;
const pid = (key) => db.prepare('SELECT id FROM projects WHERE key=?').get(key).id;
const taskId = (key) => { const [k, n] = key.split('-'); return db.prepare('SELECT id FROM tasks WHERE project_id=? AND number=?').get(pid(k), Number(n)).id; };

test('authentication', async () => {
  assert.equal((await fetch(`${base}/api/tasks`)).status, 401);
  const bad = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'manager@demo.test', password: 'nope' }) });
  assert.equal(bad.status, 401);
});

test('roles are enforced on the server', async () => {
  const member = await as('member@demo.test');
  const manager = await as('manager@demo.test');
  const newProject = { key: 'NEW', name: 'New', ownerId: uid('manager@demo.test') };
  assert.equal((await member('POST', '/api/projects', newProject)).status, 403);
  assert.equal((await member('POST', `/api/projects/${pid('WEB')}/archive`)).status, 403);
  assert.equal((await member('PUT', `/api/projects/${pid('WEB')}/members`, { userIds: [] })).status, 403);
  assert.equal((await member('DELETE', `/api/tasks/${taskId('WEB-10')}`)).status, 403);
  assert.equal((await manager('POST', '/api/projects', newProject)).status, 201);
  assert.equal((await manager('POST', '/api/projects', newProject)).status, 422, 'duplicate key rejected');
});

test('members only see projects they belong to', async () => {
  const member = await as('member@demo.test'); // Ravi is not in ERP
  const projects = (await member('GET', '/api/projects')).body.items.map((p) => p.key);
  assert.ok(projects.includes('WEB') && !projects.includes('ERP'));
  assert.equal((await member('GET', `/api/tasks/${taskId('ERP-1')}`)).status, 404);
  assert.equal((await member('GET', `/api/projects/${pid('ERP')}`)).status, 404);
  const list = (await member('GET', '/api/tasks?pageSize=100')).body;
  assert.ok(list.items.every((t) => t.projectKey !== 'ERP'));
  assert.equal((await member('POST', `/api/projects/${pid('ERP')}/tasks`, { title: 'x' })).status, 404);
});

test('task lifecycle rules', async () => {
  const m = await as('member@demo.test');
  const P = pid('WEB');
  const a = (await m('POST', `/api/projects/${P}/tasks`, { title: 'Lifecycle A' })).body.task;
  const b = (await m('POST', `/api/projects/${P}/tasks`, { title: 'Lifecycle B' })).body.task;
  assert.deepEqual(a.allowedTransitions, ['in_progress']);

  const jump = await m('POST', `/api/tasks/${a.id}/status`, { status: 'done' });
  assert.equal(jump.status, 422);
  assert.match(jump.body.error, /Backlog to Done/);

  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'blocked' })).status, 422, 'cannot block from backlog');
  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'in_progress' })).status, 200);
  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'blocked' })).status, 200);
  const bad = await m('POST', `/api/tasks/${a.id}/status`, { status: 'in_review' });
  assert.equal(bad.status, 422, 'blocked can only return to where it came from');
  assert.equal((await m('GET', `/api/tasks/${a.id}`)).body.task.blockedFrom, 'in_progress');
  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'in_progress' })).status, 200, 'unblock');
  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'in_review' })).status, 200);

  // B blocks A; A cannot be done until B is done
  assert.equal((await m('PATCH', `/api/tasks/${a.id}`, { blockerIds: [b.id] })).status, 200);
  const blocked = await m('POST', `/api/tasks/${a.id}/status`, { status: 'done' });
  assert.equal(blocked.status, 422);
  assert.ok(blocked.body.error.includes(b.key));
  assert.ok(!(await m('GET', `/api/tasks/${a.id}`)).body.task.allowedTransitions.includes('done'));

  for (const s of ['in_progress', 'in_review', 'done']) assert.equal((await m('POST', `/api/tasks/${b.id}/status`, { status: s })).status, 200);
  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'done' })).status, 200);
  assert.equal((await m('POST', `/api/tasks/${a.id}/status`, { status: 'in_progress' })).status, 200, 'reopen');
});

test('blockers: same project only, no cycles', async () => {
  const m = await as('manager@demo.test');
  const x = (await m('POST', `/api/projects/${pid('WEB')}/tasks`, { title: 'X' })).body.task;
  const y = (await m('POST', `/api/projects/${pid('WEB')}/tasks`, { title: 'Y', blockerIds: [x.id] })).body.task;
  assert.equal((await m('PATCH', `/api/tasks/${x.id}`, { blockerIds: [y.id] })).status, 422, 'cycle');
  assert.equal((await m('PATCH', `/api/tasks/${x.id}`, { blockerIds: [x.id] })).status, 422, 'self');
  assert.equal((await m('PATCH', `/api/tasks/${x.id}`, { blockerIds: [taskId('APP-1')] })).status, 422, 'other project');
});

test('assignment is limited to project members; removing a member unassigns them', async () => {
  const m = await as('manager@demo.test');
  const t = taskId('WEB-5');
  const neha = uid('neha@demo.test'); // not in WEB
  assert.equal((await m('PUT', `/api/tasks/${t}/assignees`, { assigneeIds: [neha] })).status, 422);

  const karan = uid('karan@demo.test');
  const before = db.prepare(`SELECT COUNT(*) n FROM task_assignees a JOIN tasks t ON t.id=a.task_id WHERE t.project_id=? AND a.user_id=?`).get(pid('WEB'), karan).n;
  assert.ok(before > 0);
  const members = (await m('GET', `/api/projects/${pid('WEB')}`)).body.members.map((u) => u.id).filter((id) => id !== karan);
  const res = await m('PUT', `/api/projects/${pid('WEB')}/members`, { userIds: members });
  assert.equal(res.body.unassignedTasks, before);
  const after = db.prepare(`SELECT COUNT(*) n FROM task_assignees a JOIN tasks t ON t.id=a.task_id WHERE t.project_id=? AND a.user_id=?`).get(pid('WEB'), karan).n;
  assert.equal(after, 0);
  const tl = (await m('GET', `/api/tasks/${taskId('WEB-5')}/timeline`)).body.items;
  assert.ok(tl.some((e) => e.type === 'unassigned' && e.oldValue === 'Karan Gill'));
  // Karan still has assignments elsewhere (APP, ERP) and sees them in his personal list
  const mine = (await (await as('karan@demo.test'))('GET', '/api/tasks?assignee=me&pageSize=100')).body;
  assert.ok(mine.total > 0 && mine.items.every((i) => i.assignees.some((a) => a.id === karan)));
});

test('list: server-side search, filters, sort, pagination', async () => {
  const m = await as('manager@demo.test');
  const all = (await m('GET', '/api/tasks?pageSize=5&page=2')).body;
  assert.equal(all.items.length, 5);
  assert.ok(all.total > 5 && all.page === 2 && all.pages > 1);
  assert.ok((await m('GET', '/api/tasks?q=ssl')).body.items.every((t) => /ssl/i.test(t.title + t.description)));
  assert.equal((await m('GET', '/api/tasks?q=%25')).body.total, 0, 'LIKE wildcards are escaped');
  const overdue = (await m('GET', '/api/tasks?overdue=1&pageSize=100')).body;
  assert.ok(overdue.total > 0 && overdue.items.every((t) => t.overdue && t.status !== 'done'));
  const due = (await m('GET', '/api/tasks?sort=due&order=asc&pageSize=100&status=backlog,in_progress')).body.items;
  const dates = due.map((t) => t.dueDate).filter(Boolean);
  assert.deepEqual(dates, [...dates].sort());
  assert.equal(due.findIndex((t) => !t.dueDate) >= due.findLastIndex((t) => t.dueDate), true, 'no-due-date tasks sort last');
  const pri = (await m('GET', '/api/tasks?sort=priority&pageSize=100&project=' + pid('APP'))).body.items;
  assert.equal(pri[0].priority, 'urgent');
  assert.equal((await m('GET', '/api/tasks?status=bogus')).status, 400);
  assert.equal((await m('GET', '/api/tasks?sort=bogus')).status, 400);
  assert.equal((await m('GET', `/api/tasks?project=${pid('ARC')}`)).body.total, 0, 'archived hidden by default');
  assert.ok((await m('GET', `/api/tasks?project=${pid('ARC')}&includeArchived=1`)).body.total > 0);
});

test('bulk actions report per-task results', async () => {
  const m = await as('manager@demo.test');
  const ids = [taskId('SUP-4'), taskId('SUP-5'), taskId('SUP-9')]; // backlog, in_progress, backlog
  const r = (await m('POST', '/api/tasks/bulk', { ids, action: { type: 'status', status: 'in_progress' } })).body;
  assert.equal(r.succeeded, 2);
  assert.equal(r.failed, 1);
  assert.match(r.results.find((x) => !x.ok).message, /already In Progress/);
  assert.equal(db.prepare('SELECT status FROM tasks WHERE id=?').get(ids[0]).status, 'in_progress', 'good ones still applied');

  const due = (await m('POST', '/api/tasks/bulk', { ids, action: { type: 'due_date', dueDate: '2031-01-31' } })).body;
  assert.equal(due.succeeded, 3);
  const asg = (await m('POST', '/api/tasks/bulk', { ids: [taskId('SUP-4'), taskId('WEB-7')], action: { type: 'assignee', mode: 'add', userId: uid('sam@demo.test') } })).body;
  assert.equal(asg.results[0].ok, true);
  assert.equal(asg.results[1].ok, false);
  assert.match(asg.results[1].message, /not a member/);
  assert.equal((await m('POST', '/api/tasks/bulk', { ids: [], action: { type: 'status' } })).status, 400);

  const member = await as('member@demo.test'); // cannot touch ERP tasks even through bulk
  const hidden = (await member('POST', '/api/tasks/bulk', { ids: [taskId('ERP-9')], action: { type: 'due_date', dueDate: '2031-01-01' } })).body;
  assert.equal(hidden.results[0].ok, false);
});

test('CSV export follows the filters and is formula-safe', async () => {
  const m = await as('manager@demo.test');
  const t = (await m('POST', `/api/projects/${pid('SUP')}/tasks`, { title: '=HYPERLINK("http://x","y"), "quoted"' })).body.task;
  const csv = (await m('GET', `/api/tasks/export.csv?project=${pid('SUP')}&q=HYPERLINK`)).body;
  const lines = csv.replace('\uFEFF', '').trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('Key,Project,Title'));
  assert.ok(lines[1].includes(`"'=HYPERLINK(""http://x"",""y""), ""quoted"""`));
  assert.ok(lines[1].startsWith(t.key));
});

test('timeline records every change and cannot be rewritten', async () => {
  const m = await as('manager@demo.test');
  const t = (await m('POST', `/api/projects/${pid('SUP')}/tasks`, { title: 'History', assigneeIds: [uid('sam@demo.test')] })).body.task;
  await m('PATCH', `/api/tasks/${t.id}`, { title: 'History v2', priority: 'high', dueDate: '2030-05-05' });
  await m('POST', `/api/tasks/${t.id}/status`, { status: 'in_progress' });
  await m('POST', `/api/tasks/${t.id}/comments`, { body: 'hello' });
  await m('PUT', `/api/tasks/${t.id}/assignees`, { assigneeIds: [] });
  const items = (await m('GET', `/api/tasks/${t.id}/timeline`)).body.items;
  const sig = items.map((e) => [e.type, e.field, e.oldValue, e.newValue].map((v) => v ?? 'null').join('|'));
  for (const expected of ['created|null|null|History', 'assigned|assignee|null|Sam Dhillon', 'field_change|title|History|History v2',
    'field_change|priority|medium|high', 'field_change|status|backlog|in_progress', 'unassigned|assignee|Sam Dhillon|null']) {
    assert.ok(sig.includes(expected), `missing ${expected}\n${sig.join('\n')}`);
  }
  assert.ok(items.some((e) => e.type === 'comment' && e.body === 'hello' && e.actor === 'Asha Kapoor'));
  // No API surface for editing/deleting history…
  assert.equal((await m('DELETE', `/api/tasks/${t.id}/timeline`)).status, 404);
  // …and the database itself refuses, even for code that bypasses the API.
  assert.throws(() => db.prepare('UPDATE task_events SET body=? WHERE task_id=?').run('x', t.id), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM task_events WHERE task_id=?').run(t.id), /append-only/);
  // Deleting a task (soft) keeps its history.
  assert.equal((await m('DELETE', `/api/tasks/${t.id}`)).status, 200);
  assert.equal((await m('GET', `/api/tasks/${t.id}`)).status, 404);
  assert.ok(db.prepare('SELECT COUNT(*) n FROM task_events WHERE task_id=?').get(t.id).n >= items.length);
});

test('overdue alerts: badge count, dismissal, and return when due date changes', async () => {
  const karan = await as('karan@demo.test');
  const manager = await as('manager@demo.test');
  const first = (await karan('GET', '/api/alerts')).body;
  assert.ok(first.count > 0 && first.items.every((t) => t.overdue && t.assignees.some((a) => a.name === 'Karan Gill')));
  const target = first.items[0];
  assert.equal((await (await as('member@demo.test'))('POST', `/api/alerts/${target.id}/dismiss`)).status, 403, 'only assignees dismiss');

  assert.equal((await karan('POST', `/api/alerts/${target.id}/dismiss`)).status, 200);
  const second = (await karan('GET', '/api/alerts')).body;
  assert.equal(second.count, first.count - 1);
  assert.ok(!second.items.some((t) => t.id === target.id));

  await manager('PATCH', `/api/tasks/${target.id}`, { dueDate: '2020-01-01' }); // still overdue, different date
  assert.ok((await karan('GET', '/api/alerts')).body.items.some((t) => t.id === target.id), 'alert returns');
  await karan('POST', `/api/alerts/${target.id}/dismiss`);
  assert.ok(!(await karan('GET', '/api/alerts')).body.items.some((t) => t.id === target.id));
  await manager('PATCH', `/api/tasks/${target.id}`, { dueDate: '2031-01-01' }); // future => no alert
  assert.ok(!(await karan('GET', '/api/alerts')).body.items.some((t) => t.id === target.id));
});

test('dashboard', async () => {
  const d = (await (await as('manager@demo.test'))('GET', '/api/dashboard')).body;
  assert.ok(d.open > 0 && d.overdue > 0);
  assert.equal(d.completionsByWeek.length, 8);
  assert.ok(d.completionsByWeek.reduce((n, w) => n + w.completed, 0) > 0);
  assert.equal(Object.values(d.byStatus).length, 5);
  assert.ok(d.byAssignee.length > 0);
  const dm = (await (await as('member@demo.test'))('GET', '/api/dashboard')).body;
  assert.ok(dm.open < d.open, 'members only count their own projects');
});

test('archived projects are hidden but keep their data, and are read-only', async () => {
  const m = await as('manager@demo.test');
  const P = pid('SUP');
  assert.equal((await m('POST', `/api/projects/${P}/archive`)).body.project.archived, true);
  assert.ok(!(await m('GET', '/api/projects')).body.items.some((p) => p.key === 'SUP'));
  assert.ok((await m('GET', '/api/projects?archived=1')).body.items.some((p) => p.key === 'SUP'));
  assert.equal((await m('POST', `/api/projects/${P}/tasks`, { title: 'nope' })).status, 422);
  assert.equal((await m('POST', `/api/projects/${P}/restore`)).body.project.archived, false);
  assert.equal((await m('POST', `/api/projects/${P}/tasks`, { title: 'fine' })).status, 201);
});
