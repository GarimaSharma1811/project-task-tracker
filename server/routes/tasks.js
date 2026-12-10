const router = require('express').Router();
const T = require('../lib/tasks');
const Q = require('../lib/query');
const db = require('../db');

const id = (req) => Number(req.params.id);
const one = (user, taskId) => ({ task: T.serialize(T.loadTask(user, taskId)) });

router.get('/', (req, res) => res.json(Q.listTasks(req.user, req.query)));

router.get('/export.csv', (req, res) => {
  const stamp = new Date().toISOString().slice(0, 10);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tasks-${stamp}.csv"` });
  res.send('\uFEFF' + Q.exportCsv(req.user, req.query)); // BOM so Excel reads UTF-8 correctly
});

router.post('/bulk', (req, res) => res.json(Q.bulk(req.user, req.body)));

router.get('/:id', (req, res) => res.json(one(req.user, id(req))));

router.patch('/:id', (req, res) => {
  T.updateTask(req.user, id(req), req.body || {});
  res.json(one(req.user, id(req)));
});

router.post('/:id/status', (req, res) => {
  db.transaction(() => T.applyStatus(T.loadTask(req.user, id(req), { write: true }), req.body?.status, req.user))();
  res.json(one(req.user, id(req)));
});

router.put('/:id/assignees', (req, res) => {
  T.updateTask(req.user, id(req), { assigneeIds: req.body?.assigneeIds });
  res.json(one(req.user, id(req)));
});

router.get('/:id/timeline', (req, res) => res.json({ items: T.timeline(req.user, id(req)) }));

router.post('/:id/comments', (req, res) => {
  T.addComment(req.user, id(req), req.body?.body);
  res.status(201).json({ items: T.timeline(req.user, id(req)) });
});

router.delete('/:id', (req, res) => {
  T.deleteTask(req.user, id(req));
  res.json({ ok: true });
});

module.exports = router;
