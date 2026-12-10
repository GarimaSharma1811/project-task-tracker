// Demo data. Runs automatically on first boot when the database is empty, or manually:
//   npm run seed   (wipes the local database file first)
// Timeline events are inserted directly with backdated timestamps so the dashboard's
// 8-week chart and the overdue alerts have realistic history on day one.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo@1234';

const USERS = [
  ['Asha Kapoor', 'manager@demo.test', 'manager'],
  ['Rahul Verma', 'manager2@demo.test', 'manager'],
  ['Ravi Singh', 'member@demo.test', 'member'],
  ['Meera Nair', 'meera@demo.test', 'member'],
  ['Karan Gill', 'karan@demo.test', 'member'],
  ['Neha Joshi', 'neha@demo.test', 'member'],
  ['Sam Dhillon', 'sam@demo.test', 'member'],
];

// owner, members, archived?
const PROJECTS = {
  WEB: { name: 'Acme Website Redesign', desc: 'New marketing site and CMS for Acme Corp.', owner: 'Asha Kapoor', members: ['Ravi Singh', 'Meera Nair', 'Karan Gill'] },
  APP: { name: 'Nimbus Mobile App', desc: 'iOS and Android companion app for Nimbus customers.', owner: 'Rahul Verma', members: ['Karan Gill', 'Neha Joshi', 'Sam Dhillon', 'Ravi Singh'] },
  ERP: { name: 'Orion ERP Migration', desc: 'Move finance and inventory from the legacy system to the new ERP.', owner: 'Asha Kapoor', members: ['Karan Gill', 'Meera Nair', 'Neha Joshi'] },
  SUP: { name: 'Harbor Co Support Retainer', desc: 'Monthly support and maintenance retainer.', owner: 'Rahul Verma', members: ['Sam Dhillon', 'Neha Joshi', 'Ravi Singh'] },
  ARC: { name: 'Legacy Portal Handover', desc: 'Completed engagement, kept for reference.', owner: 'Asha Kapoor', members: ['Meera Nair', 'Sam Dhillon'], archived: true },
};

// [title, priority, status, dueInDays, assignees, createdDaysAgo, doneDaysAgo, blockedBy(task numbers)]
const TASKS = {
  WEB: [
    ['Audit existing site content', 'medium', 'done', -30, ['Meera Nair'], 50, 40],
    ['Define information architecture', 'high', 'done', -22, ['Meera Nair', 'Ravi Singh'], 45, 30],
    ['Design homepage wireframes', 'high', 'done', -15, ['Ravi Singh'], 40, 20, [2]],
    ['Build responsive navigation component', 'medium', 'in_review', -2, ['Karan Gill'], 25, 0, [3]],
    ['Implement homepage hero section', 'high', 'in_progress', 3, ['Karan Gill', 'Ravi Singh'], 20, 0, [3]],
    ['Set up CMS content types', 'medium', 'in_progress', -4, ['Meera Nair'], 22],
    ['Accessibility pass (WCAG AA)', 'high', 'backlog', 14, [], 18, 0, [4, 5]],
    ['Migrate blog posts', 'low', 'backlog', 21, ['Meera Nair'], 18],
    ['Cookie consent banner (waiting on legal copy)', 'medium', 'blocked:in_progress', 5, ['Karan Gill'], 15],
    ['Performance budget and Lighthouse CI', 'low', 'backlog', null, [], 10],
    ['Redirect map for old URLs', 'urgent', 'in_progress', -1, ['Karan Gill'], 12],
  ],
  APP: [
    ['Choose push notification provider', 'medium', 'done', -20, ['Neha Joshi'], 42, 35],
    ['Onboarding flow design', 'high', 'done', -12, ['Neha Joshi'], 38, 14],
    ['Auth screens (login / sign-up)', 'high', 'done', -8, ['Karan Gill', 'Sam Dhillon'], 35, 6],
    ['Offline cache for task list', 'high', 'in_progress', 2, ['Karan Gill'], 20, 0, [3]],
    ['Profile screen', 'medium', 'in_review', 1, ['Sam Dhillon'], 14],
    ['Push notification opt-in prompt', 'medium', 'backlog', 10, ['Neha Joshi'], 12, 0, [1]],
    ['Crash reporting integration', 'urgent', 'in_progress', -3, ['Sam Dhillon'], 9],
    ['App store listing assets', 'low', 'backlog', 25, ['Neha Joshi'], 8],
    ['Biometric login', 'medium', 'blocked:in_review', -1, ['Karan Gill'], 16, 0, [3]],
    ['Beta test plan', 'medium', 'backlog', 7, ['Ravi Singh'], 6],
    ['Dark mode', 'low', 'backlog', null, [], 5],
  ],
  ERP: [
    ['Inventory data mapping spreadsheet', 'high', 'done', -35, ['Meera Nair'], 60, 50],
    ['Vendor master clean-up', 'medium', 'done', -25, ['Neha Joshi'], 55, 28],
    ['Chart of accounts import script', 'urgent', 'done', -10, ['Karan Gill'], 40, 9, [1]],
    ['Purchase order workflow configuration', 'high', 'in_review', 0, ['Meera Nair', 'Karan Gill'], 30],
    ['User role matrix sign-off', 'high', 'in_progress', -6, ['Neha Joshi'], 28],
    ['Parallel-run reconciliation report', 'urgent', 'in_progress', 4, ['Karan Gill', 'Neha Joshi'], 15, 0, [3]],
    ['Cutover rehearsal #1', 'urgent', 'backlog', 12, ['Karan Gill'], 14, 0, [4, 5, 6]],
    ['Training material for finance team', 'medium', 'backlog', 18, ['Meera Nair'], 10],
    ['Decommission legacy reports', 'low', 'backlog', 40, [], 8],
    ['Data retention policy review', 'medium', 'in_progress', -9, ['Neha Joshi'], 33],
  ],
  SUP: [
    ['Ticket #4412: invoice PDF fails to render', 'urgent', 'done', -3, ['Sam Dhillon'], 8, 0],
    ['Ticket #4418: SSO redirect loop', 'high', 'in_progress', -1, ['Ravi Singh'], 6],
    ['Monthly uptime report (Nov)', 'medium', 'done', -7, ['Neha Joshi'], 22, 1],
    ['Monthly uptime report (Dec)', 'medium', 'backlog', 20, ['Neha Joshi'], 3],
    ['Renew SSL certificates', 'high', 'in_progress', 6, ['Sam Dhillon', 'Ravi Singh'], 10],
    ['Ticket #4421: slow dashboard', 'medium', 'in_review', 2, ['Ravi Singh'], 5],
    ['Quarterly service review deck', 'medium', 'backlog', 15, ['Rahul Verma'], 4],
    ['Ticket #4399: export encoding', 'low', 'done', -14, ['Sam Dhillon'], 25, 12],
    ['Knowledge base refresh', 'low', 'backlog', null, [], 2],
    ['Ticket #4425: password reset email delayed', 'high', 'backlog', -2, [], 4],
  ],
  ARC: [
    ['Legacy portal handover notes', 'medium', 'done', -60, ['Meera Nair'], 100, 70],
    ['Archive old server', 'low', 'done', -50, ['Sam Dhillon'], 95, 65],
    ['Final invoice reconciliation', 'medium', 'backlog', -40, ['Meera Nair'], 90],
  ],
};

const COMMENTS = [
  ['WEB-9', 'Karan Gill', 'Legal still has not sent the final wording. Marking blocked until they do.', 3],
  ['WEB-11', 'Asha Kapoor', 'This is urgent, the campaign links go live Friday. Karan, can you prioritise?', 2],
  ['APP-9', 'Karan Gill', 'Waiting on the iOS keychain entitlement from the client.', 4],
  ['ERP-5', 'Asha Kapoor', 'Finance director is travelling. I will chase for sign-off on Thursday.', 5],
  ['SUP-2', 'Ravi Singh', 'Reproduced on staging. Looks like a cookie SameSite issue after the IdP update.', 1],
  ['ERP-4', 'Meera Nair', 'Three approval tiers configured, one more to go.', 0],
];

function run() {
  const db = require('./db');
  const hash = bcrypt.hashSync(PASSWORD, 10);
  const now = Date.now();
  const ts = (daysAgo, frac = 0) => new Date(now - (daysAgo + frac) * 864e5).toISOString().slice(0, 19).replace('T', ' ');
  const dateOffset = (d) => (d == null ? null : new Date(now + d * 864e5).toISOString().slice(0, 10));

  db.transaction(() => {
    const uid = {};
    for (const [name, email, role] of USERS) {
      uid[name] = db.prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?,?,?,?)').run(email, name, hash, role).lastInsertRowid;
    }
    const ev = (taskId, actor, type, o, at) => db.prepare(`INSERT INTO task_events
      (task_id, actor_id, type, field, old_value, new_value, body, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(taskId, actor, type, o.field ?? null, o.old ?? null, o.new ?? null, o.body ?? null, at);

    const taskIds = {};
    for (const [key, p] of Object.entries(PROJECTS)) {
      const pid = db.prepare('INSERT INTO projects (key, name, description, owner_id, archived_at, created_at) VALUES (?,?,?,?,?,?)')
        .run(key, p.name, p.desc, uid[p.owner], p.archived ? ts(5) : null, ts(110)).lastInsertRowid;
      [p.owner, ...p.members].forEach((n) => db.prepare('INSERT INTO project_members VALUES (?,?)').run(pid, uid[n]));

      TASKS[key].forEach((row, i) => {
        const [title, priority, st, due, assignees, created, doneAgo, blockedBy] = row;
        const number = i + 1;
        const [status, blockedFrom] = st.split(':');
        const owner = uid[p.owner];
        const worker = assignees.length ? uid[assignees[0]] : owner;
        const id = db.prepare(`INSERT INTO tasks (project_id, number, title, description, priority, status, blocked_from, due_date,
            created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
          .run(pid, number, title, `${title}.\n\nPart of the ${p.name} engagement.`, priority, status, blockedFrom || null,
            dateOffset(due), owner, ts(created), ts(status === 'done' ? doneAgo : Math.max(created * 0.3, 0))).lastInsertRowid;
        taskIds[`${key}-${number}`] = id;

        ev(id, owner, 'created', { new: title }, ts(created));
        assignees.forEach((n) => ev(id, owner, 'assigned', { field: 'assignee', new: n }, ts(created, -0.01)));
        assignees.forEach((n) => db.prepare('INSERT INTO task_assignees VALUES (?,?)').run(id, uid[n]));

        if (blockedBy?.length) ev(id, owner, 'field_change', { field: 'blockers', old: '', new: blockedBy.map((n) => `${key}-${n}`).join(', ') }, ts(created, -0.02));

        const path = status === 'done' ? ['in_progress', 'in_review', 'done']
          : status === 'in_review' ? ['in_progress', 'in_review']
          : status === 'in_progress' ? ['in_progress']
          : status === 'blocked' ? (blockedFrom === 'in_review' ? ['in_progress', 'in_review', 'blocked'] : ['in_progress', 'blocked'])
          : [];
        const end = status === 'done' ? doneAgo : created * 0.2;
        path.forEach((to, k) => {
          const from = k === 0 ? 'backlog' : path[k - 1];
          const at = ts(created - (created - end) * ((k + 1) / path.length));
          ev(id, worker, 'field_change', { field: 'status', old: from, new: to }, at);
        });
        (blockedBy || []).forEach((n) => db.prepare('INSERT INTO task_blockers VALUES (?,?)').run(id, taskIds[`${key}-${n}`]));
      });
      db.prepare('UPDATE projects SET next_number = ? WHERE id = ?').run(TASKS[key].length + 1, pid);
    }
    for (const [k, who, body, ago] of COMMENTS) ev(taskIds[k], uid[who], 'comment', { body }, ts(ago));
  })();
  console.log(`Seeded demo data. Demo password for every account: ${PASSWORD}`);
}

if (require.main === module) {
  if (process.argv.includes('--reset')) {
    const f = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'app.db');
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(f + suffix, { force: true });
  }
  run();
}
module.exports = { run };
