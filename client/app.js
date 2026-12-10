
/* Task Tracker front-end: plain JS, no build step. All data shaping (search, filter, sort,
   paging, rules) happens on the server; this file only renders and sends intents.
   Text is always inserted with textContent (never innerHTML), so user content cannot inject markup. */
'use strict';

const STATUS = { backlog: 'Backlog', in_progress: 'In Progress', in_review: 'In Review', done: 'Done', blocked: 'Blocked' };
const PRIORITY = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };
const me = { user: null, users: [], alerts: 0 };

// ---------- helpers ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  const add = (c) => { if (Array.isArray(c)) c.forEach(add); else if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return el;
}
const svg = (tag, attrs, ...kids) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
  kids.forEach((k) => el.append(k.nodeType ? k : document.createTextNode(k)));
  return el;
};
const fmtTime = (s) => new Date(`${s.replace(' ', 'T')}Z`).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const fmtDate = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString([], { dateStyle: 'medium' }) : '—');
const isMgr = () => me.user?.role === 'manager';
const pill = (s) => h('span', { class: `pill s-${s}` }, STATUS[s]);

function toast(msg, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3000);
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401 && me.user) {
    me.user = null;
    showLogin();
  }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

async function act(fn, { ok, rerender = true } = {}) {
  try {
    const r = await fn();
    if (ok) toast(ok);
    if (rerender) await route();
    return r;
  } catch (e) {
    toast(e.message, 'error');
  }
}

const qs = (o) => new URLSearchParams(
  Object.entries(o).filter(([, v]) => v !== '' && v != null && v !== false)
).toString();

// ---------- shell + routing ----------
const app = document.getElementById('app');

function showLogin() {
  const email = h('input', { type: 'email', value: 'manager@demo.test', required: true, autocomplete: 'username' });
  const pass = h('input', { type: 'password', value: 'Demo@1234', required: true, autocomplete: 'current-password' });
  const err = h('div', { class: 'overdue small' });

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      try {
        me.user = (await api('POST', '/api/auth/login', {
          email: email.value,
          password: pass.value
        })).user;
        await boot();
      } catch (x) {
        err.textContent = x.message;
      }
    }
  },
    h('h1', {}, 'Task Tracker'),
    h('label', { class: 'field' }, 'Email', email),
    h('br'),
    h('label', { class: 'field' }, 'Password', pass),
    h('br'),
    err,
    h('button', { class: 'primary', type: 'submit' }, 'Sign in'),
    h('div', { class: 'demo' },
      h('b', {}, 'Demo accounts '),
      '(password ',
      h('code', {}, 'Demo@1234'),
      '): ',
      h('code', {}, 'manager@demo.test'),
      ' (manager), ',
      h('code', {}, 'member@demo.test'),
      ' (member)'
    )
  );

  app.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card' }, form)));
}

function shell(content, active) {
  const link = (href, label, extra) => h('a', {
    href,
    class: active === href ? 'active' : ''
  }, label, extra);

  const nav = h('nav', {},
    h('span', { class: 'brand' }, '✅ Task Tracker'),
    link('#/dashboard', 'Dashboard'),
    link('#/projects', 'Projects'),
    link('#/tasks', 'All tasks'),
    link('#/mine', 'My tasks'),
    link('#/alerts', 'Alerts',
      me.alerts ? h('span', {
        class: 'badge',
        title: 'Overdue tasks assigned to you'
      }, me.alerts) : null
    ),
    h('span', {
      class: 'right muted small',
      style: 'color:#c9d3e6'
    }, `${me.user.name} · ${me.user.role}`),
    h('button', {
      onclick: async () => {
        await api('POST', '/api/auth/logout');
        me.user = null;
        showLogin();
      }
    }, 'Sign out')
  );

  app.replaceChildren(nav, h('main', {}, content));
}

const routes = [
  [/^#\/dashboard$/, viewDashboard, '#/dashboard'],
  [/^#\/projects$/, viewProjects, '#/projects'],
  [/^#\/projects\/(\d+)$/, viewProject, '#/projects'],
  [/^#\/tasks$/, (_, q) => viewTaskPage('All tasks', Object.fromEntries(q)), '#/tasks'],
  [/^#\/mine$/, () => viewTaskPage('My tasks', { assignee: 'me' }, true), '#/mine'],
  [/^#\/tasks\/(\d+)$/, viewTask, '#/tasks'],
  [/^#\/alerts$/, viewAlerts, '#/alerts']
];

let renderToken = 0;

async function route() {
  if (!me.user) return;
  const token = ++renderToken;
  const [path, query = ''] = (location.hash || '#/dashboard').split('?');
  const hit = routes.find(([re]) => re.test(path));

  try {
    const alerts = await api('GET', '/api/alerts');
    me.alerts = alerts.count;
    const [re, view, active] = hit || routes[0];
    const m = path.match(re) || [];
    const content = await view(m[1], new URLSearchParams(query), alerts);
    if (token === renderToken) shell(content, active);
  } catch (e) {
    if (token === renderToken && me.user) {
      shell(
        h('div', { class: 'card' },
          h('h1', {}, 'Something went wrong'),
          e.message,
          h('p', {}, h('a', { href: '#/dashboard' }, 'Back to dashboard'))
        ),
        ''
      );
    }
  }
}

async function boot() {
  me.users = (await api('GET', '/api/users')).items;
  if (!location.hash) location.hash = '#/dashboard';
  await route();
}

window.addEventListener('hashchange', route);

// ---------- dashboard ----------
function bars(rows, max) {
  return rows.map(([label, n, cls, href]) =>
    h('div', { class: 'bar-row' },
      h('span', { class: 'lbl' }, href ? h('a', { href }, label) : label),
      h('div', { class: 'bar' }, (() => {
        const i = h('i');
        i.style.width = `${max ? (n / max) * 100 : 0}%`;
        return i;
      })()),
      h('span', { class: 'num' }, n)
    )
  );
}

async function viewDashboard() {
  const d = await api('GET', '/api/dashboard');
  const stat = (label, n, href, cls = '') =>
    h('div', { class: 'card' },
      h('div', { class: 'muted' }, label),
      h('div', { class: `stat ${cls}` }, href ? h('a', { href }, n) : n)
    );

  const maxS = Math.max(1, ...Object.values(d.byStatus));
  const assignees = [
    ...d.byAssignee.map((a) => [
      a.name,
      a.open,
      '',
      `#/tasks?${qs({
        assignee: a.userId,
        status: 'backlog,in_progress,in_review,blocked'
      })}`
    ]),
    [
      'Unassigned',
      d.unassigned,
      '',
      '#/tasks?assignee=none&status=backlog,in_progress,in_review,blocked'
    ]
  ];
  const maxA = Math.max(1, ...assignees.map((a) => a[1]));

  const W = 520, H = 170, pad = 24;
  const max = Math.max(1, ...d.completionsByWeek.map((w) => w.completed));
  const bw = (W - pad * 2) / 8;

  const chart = svg('svg', {
    class: 'chart',
    viewBox: `0 0 ${W} ${H}`,
    width: '100%',
    role: 'img',
    'aria-label': 'Tasks completed per week, last 8 weeks'
  },
    ...d.completionsByWeek.flatMap((w, i) => {
      const bh = (w.completed / max) * (H - 50);
      return [
        svg('rect', {
          x: pad + i * bw + 8,
          y: H - 28 - bh,
          width: bw - 16,
          height: Math.max(bh, w.completed ? 2 : 0),
          rx: 3,
          fill: '#315eea'
        }),
        svg('text', {
          x: pad + i * bw + bw / 2,
          y: H - 32 - bh,
          'text-anchor': 'middle'
        }, w.completed),
        svg('text', {
          x: pad + i * bw + bw / 2,
          y: H - 10,
          'text-anchor': 'middle'
        }, new Date(`${w.weekStart}T00:00:00`).toLocaleDateString([], {
          month: 'short',
          day: 'numeric'
        }))
      ];
    })
  );

  return h('div', {},
    h('h1', {}, 'Dashboard'),
    h('div', { class: 'grid g4' },
      stat('Open tasks', d.open, '#/tasks?status=backlog,in_progress,in_review,blocked'),
      stat('Overdue', d.overdue, '#/tasks?overdue=1', d.overdue ? 'red' : ''),
      stat('Due this week', d.dueThisWeek),
      stat('Completed this week', d.completedThisWeek)
    ),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' },
        h('h2', {}, 'Tasks by status'),
        bars(Object.entries(d.byStatus).map(([s, n]) => [
          STATUS[s], n, s, `#/tasks?status=${s}`
        ]), maxS)
      ),
      h('div', { class: 'card' },
        h('h2', {}, 'Open tasks by assignee'),
        bars(assignees, maxA)
      )
    ),
    h('div', { class: 'card' },
      h('h2', {}, 'Completed per week (last 8 weeks, weeks start Monday)'),
      chart
    )
  );
}

// ---------- projects ----------
function userSelect(selected, name = 'owner') {
  return h('select', { name },
    me.users.map((u) => h('option', {
      value: u.id,
      selected: u.id === selected
    }, `${u.name} (${u.role})`))
  );
}

async function viewProjects(_, q) {
  const archived =
    new URLSearchParams(location.hash.split('?')[1] || '')
      .get('archived') === '1';

  const { items } = await api(
    'GET',
    `/api/projects?archived=${archived ? 1 : 0}`
  );

  const f = {
    key: h('input', {
      placeholder: 'KEY',
      maxLength: 10,
      size: 8,
      required: true
    }),
    name: h('input', {
      placeholder: 'Project name',
      required: true
    }),
    desc: h('input', {
      placeholder: 'Description'
    }),
    owner: userSelect(me.user.id)
  };

  const create = isMgr() && !archived && h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      act(
        () => api('POST', '/api/projects', {
          key: f.key.value,
          name: f.name.value,
          description: f.desc.value,
          ownerId: Number(f.owner.value)
        }),
        { ok: 'Project created' }
      );
    }
  },
    h('h2', {}, 'New project'),
    h('div', { class: 'row' },
      f.key,
      f.name,
      f.desc,
      f.owner,
      h('button', { class: 'primary' }, 'Create')
    )
  );

  // Search projects by key, name, description or owner.
  const search = h('input', {
    type: 'search',
    placeholder: 'Search projects by name, key or owner...',
    'aria-label': 'Search projects',
    style: 'width:min(100%, 420px)'
  });

  const body = h('tbody');
  const count = h('span', {
    class: 'muted small'
  }, `${items.length} projects`);

  function renderRows(term = '') {
    const needle = term.trim().toLowerCase();

    const filtered = items.filter((p) =>
      [p.key, p.name, p.description, p.ownerName].some((value) =>
        String(value || '').toLowerCase().includes(needle)
      )
    );

    body.replaceChildren();
    count.textContent = `${filtered.length} of ${items.length} projects`;

    filtered.forEach((p) => {
      const total = Number(p.totalTasks) || 0;
      const open = Number(p.openTasks) || 0;
      const completed = Math.max(0, total - open);
      const percent = total ? Math.round((completed / total) * 100) : 0;

      const progress = h('div', {
        class: 'project-progress',
        style: 'display:flex;flex-direction:column;gap:5px;min-width:125px'
      },
        h('div', {
          class: 'project-progress-track',
          style: 'height:8px;width:100%;background:#edf0f6;border-radius:20px;overflow:hidden',
          role: 'progressbar',
          'aria-label': `${p.name} completion`,
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(percent)
        },
          h('span', {
            class: 'project-progress-fill',
            style: `display:block;height:100%;width:${percent}%;background:linear-gradient(90deg,#315eea,#6385f4);border-radius:20px`
          })
        ),
        h('span', {
          class: 'small muted'
        }, `${percent}% · ${completed}/${total} done`)
      );

      body.append(
        h('tr', {},
          h('td', {}, h('b', {}, p.key)),
          h('td', {},
            h('a', { href: `#/projects/${p.id}` }, p.name),
            h('div', { class: 'muted small' }, p.description)
          ),
          h('td', {}, p.ownerName),
          h('td', {}, p.memberCount),
          h('td', {}, `${open} / ${total}`),
          h('td', {}, progress),
          h('td', {},
            isMgr() && h('button', {
              onclick: () => act(
                () => api('POST', `/api/projects/${p.id}/${archived ? 'restore' : 'archive'}`),
                { ok: archived ? 'Project restored' : 'Project archived' }
              )
            }, archived ? 'Restore' : 'Archive')
          )
        )
      );
    });

    if (!filtered.length) {
      body.append(
        h('tr', {},
          h('td', {
            colspan: 7,
            class: 'empty'
          },
            needle
              ? 'No projects match your search.'
              : archived
                ? 'No archived projects.'
                : 'No projects yet.'
          )
        )
      );
    }
  }

  search.addEventListener('input', () => renderRows(search.value));
  renderRows();

  return h('div', {},
    h('div', { class: 'row' },
      h('h1', {}, archived ? 'Archived projects' : 'Projects'),
      h('a', {
        class: 'btn right',
        href: archived ? '#/projects' : '#/projects?archived=1'
      }, archived ? '← Active projects' : 'Show archived')
    ),
    create,
    h('div', {
      class: 'row',
      style: 'justify-content:space-between;margin:4px 0 12px'
    }, search, count),
    h('div', { class: 'card table-wrap' },
      h('table', {},
        h('thead', {},
          h('tr', {},
            ['Key', 'Name', 'Owner', 'Members', 'Open / total tasks', 'Progress', '']
              .map((c) => h('th', {}, c))
          )
        ),
        body
      )
    )
  );
}

async function viewProject(id) {
  const { project: p, members } = await api('GET', `/api/projects/${id}`);
  const parts = [
    h('div', { class: 'row' },
      h('h1', {}, `${p.key} · ${p.name}`),
      p.archived && h('span', { class: 'pill s-blocked' }, 'Archived'),
      isMgr() && h('button', {
        class: 'right',
        onclick: () => act(
          () => api('POST', `/api/projects/${p.id}/${p.archived ? 'restore' : 'archive'}`),
          { ok: p.archived ? 'Restored' : 'Archived' }
        )
      }, p.archived ? 'Restore project' : 'Archive project')
    )
  ];

  const info = h('div', { class: 'card' },
    h('div', { class: 'muted' }, p.description || 'No description.'),
    h('div', { class: 'small muted' }, `Owner: ${p.ownerName}`)
  );

  if (isMgr()) {
    const name = h('input', { value: p.name, required: true });
    const desc = h('input', { value: p.description, size: 40 });
    const owner = userSelect(p.ownerId);

    info.append(
      h('form', {
        class: 'row',
        style: 'margin-top:10px',
        onsubmit: (e) => {
          e.preventDefault();
          act(
            () => api('PATCH', `/api/projects/${p.id}`, {
              name: name.value,
              description: desc.value,
              ownerId: Number(owner.value)
            }),
            { ok: 'Project updated' }
          );
        }
      }, name, desc, owner, h('button', {}, 'Save details'))
    );
  }

  parts.push(info);

  const memberBox = h('div', {
    class: 'card'
  }, h('h2', {}, `Members (${members.length})`));

  if (isMgr() && !p.archived) {
    const checks = me.users.map((u) =>
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox',
          value: u.id,
          checked: members.some((m) => m.id === u.id),
          disabled: u.id === p.ownerId
        }),
        `${u.name}`,
        u.id === p.ownerId && h('span', {
          class: 'muted small'
        }, ' (owner)')
      )
    );

    memberBox.append(
      h('div', { class: 'row' }, checks),
      h('p', {
        class: 'small muted'
      }, 'Removing someone also unassigns them from this project’s tasks.'),
      h('button', {
        onclick: () => act(async () => {
          const r = await api('PUT', `/api/projects/${p.id}/members`, {
            userIds: checks.map((l) => l.firstChild)
              .filter((c) => c.checked)
              .map((c) => Number(c.value))
          });
          if (r.unassignedTasks) toast(`${r.unassignedTasks} task assignment(s) removed`);
        }, { ok: 'Members saved' })
      }, 'Save members')
    );
  } else {
    memberBox.append(
      h('div', {}, members.map((m) => h('span', { class: 'chip' }, m.name)))
    );
  }

  parts.push(memberBox);

  if (!p.archived) {
    const title = h('input', {
      placeholder: 'New task title',
      required: true,
      size: 36
    });
    const pri = h('select', {},
      Object.entries(PRIORITY).map(([k, v]) =>
        h('option', { value: k, selected: k === 'medium' }, v)
      )
    );
    const due = h('input', { type: 'date' });
    const who = h('select', {},
      h('option', { value: '' }, 'Unassigned'),
      members.map((m) => h('option', { value: m.id }, m.name))
    );

    parts.push(
      h('form', {
        class: 'card',
        onsubmit: (e) => {
          e.preventDefault();
          act(
            () => api('POST', `/api/projects/${p.id}/tasks`, {
              title: title.value,
              priority: pri.value,
              dueDate: due.value || null,
              assigneeIds: who.value ? [Number(who.value)] : []
            }),
            { ok: 'Task created' }
          );
        }
      },
        h('h2', {}, 'Add a task'),
        h('div', { class: 'row' }, title, pri, due, who, h('button', { class: 'primary' }, 'Add'))
      )
    );
  }

  parts.push(await taskList({ project: p.id }, { lockProject: true }));
  return h('div', {}, parts);
}

// ---------- task list (shared by All tasks, My tasks and project pages) ----------
async function viewTaskPage(title, preset, mine) {
  return h('div', {}, h('h1', {}, title), await taskList(preset, { lockAssignee: !!mine }));
}

async function taskList(preset, opts = {}) {
  const wrap = h('div');
  const f = {
    q: '',
    project: '',
    status: '',
    assignee: '',
    priority: '',
    overdue: '',
    sort: 'updated',
    order: 'desc',
    page: 1,
    ...preset
  };

  const selected = new Set();
  const { items: projects } = await api('GET', '/api/projects');
  let timer;

  const filterQuery = () => qs({
    q: f.q,
    project: f.project,
    status: f.status,
    assignee: f.assignee,
    priority: f.priority,
    overdue: f.overdue,
    sort: f.sort,
    order: f.order
  });

  let lastResults = null;

  async function load(resetPage) {
    if (resetPage) {
      f.page = 1;
      selected.clear();
      lastResults = null;
    }

    let data;
    try {
      data = await api('GET', `/api/tasks?${filterQuery()}&page=${f.page}&pageSize=20`);
    } catch (e) {
      toast(e.message, 'error');
      return;
    }

    if (data.page > data.pages) {
      f.page = data.pages;
      return load();
    }

    draw(data);
  }

  const sel = (name, options, value, onchange) =>
    h('select', {
      onchange: (e) => {
        onchange(e.target.value);
        load(true);
      }
    },
      options.map(([v, l]) =>
        h('option', {
          value: v,
          selected: String(v) === String(value)
        }, l)
      )
    );

  const bulk = {
    type: 'status',
    status: 'in_progress',
    userId: me.users[0]?.id,
    due: ''
  };

  function draw(data) {
    const controls = h('div', {
      class: 'row',
      style: 'margin-bottom:12px'
    },
      h('input', {
        type: 'search',
        placeholder: 'Search titles & descriptions…',
        value: f.q,
        size: 28,
        oninput: (e) => {
          f.q = e.target.value;
          clearTimeout(timer);
          timer = setTimeout(() => load(true), 300);
        }
      }),
      !opts.lockProject && sel('project',
        [['', 'All projects'], ...projects.map((p) => [p.id, p.key])],
        f.project,
        (v) => { f.project = v; }
      ),
      sel('status',
        [['', 'Any status'], ...Object.entries(STATUS)],
        f.status.includes(',') ? '' : f.status,
        (v) => { f.status = v; }
      ),
      !opts.lockAssignee && sel('assignee',
        [['', 'Anyone'], ['me', 'Me'], ['none', 'Unassigned'], ...me.users.map((u) => [u.id, u.name])],
        f.assignee,
        (v) => { f.assignee = v; }
      ),
      sel('priority',
        [['', 'Any priority'], ...Object.entries(PRIORITY)],
        f.priority,
        (v) => { f.priority = v; }
      ),
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: f.overdue === '1',
          onchange: (e) => {
            f.overdue = e.target.checked ? '1' : '';
            load(true);
          }
        }),
        'Overdue only'
      ),
      sel('sort',
        [['updated', 'Sort: last updated'], ['due', 'Sort: due date'], ['priority', 'Sort: priority']],
        f.sort,
        (v) => {
          f.sort = v;
          f.order = v === 'due' ? 'asc' : 'desc';
        }
      ),
      h('button', {
        title: 'Toggle sort direction',
        onclick: () => {
          f.order = f.order === 'asc' ? 'desc' : 'asc';
          load(true);
        }
      }, f.order === 'asc' ? '↑ Asc' : '↓ Desc'),
      h('a', {
        class: 'btn right',
        href: `/api/tasks/export.csv?${filterQuery()}`,
        download: ''
      }, '⬇ Export CSV')
    );

    const rows = data.items.map((t) =>
      h('tr', {
        class: selected.has(t.id) ? 'sel' : ''
      },
        h('td', {},
          h('input', {
            type: 'checkbox',
            checked: selected.has(t.id),
            'aria-label': `Select ${t.key}`,
            onchange: (e) => {
              e.target.checked ? selected.add(t.id) : selected.delete(t.id);
              draw(data);
            }
          })
        ),
        h('td', {},
          h('a', { href: `#/tasks/${t.id}` }, t.key)
        ),
        h('td', {},
          h('a', { href: `#/tasks/${t.id}` }, t.title),
          t.blockers.some((b) => b.status !== 'done') &&
            h('span', {
              class: 'muted small',
              title: 'Has unfinished blocking tasks'
            }, ' ⛔')
        ),
        h('td', {}, pill(t.status)),
        h('td', { class: `p-${t.priority}` }, PRIORITY[t.priority]),
        h('td', { class: t.overdue ? 'overdue' : '' },
          fmtDate(t.dueDate),
          t.overdue && ' (overdue)'
        ),
        h('td', {},
          t.assignees.length
            ? t.assignees.map((a) => h('span', { class: 'chip' }, a.name))
            : h('span', { class: 'muted' }, '—')
        ),
        h('td', { class: 'muted small' }, fmtTime(t.updatedAt))
      )
    );

    const all = h('input', {
      type: 'checkbox',
      'aria-label': 'Select all on this page',
      checked: data.items.length > 0 && data.items.every((t) => selected.has(t.id)),
      onchange: (e) => {
        data.items.forEach((t) =>
          e.target.checked ? selected.add(t.id) : selected.delete(t.id)
        );
        draw(data);
      }
    });

    const from = data.total ? (data.page - 1) * data.pageSize + 1 : 0;

    const pager = h('div', {
      class: 'row',
      style: 'margin-top:12px'
    },
      h('span', {
        class: 'muted'
      }, `Showing ${from}–${Math.min(data.page * data.pageSize, data.total)} of ${data.total} matching task${data.total === 1 ? '' : 's'}`),
      h('span', { class: 'right row' },
        h('button', {
          disabled: data.page <= 1,
          onclick: () => {
            f.page--;
            load();
          }
        }, '← Prev'),
        `Page ${data.page} of ${data.pages}`,
        h('button', {
          disabled: data.page >= data.pages,
          onclick: () => {
            f.page++;
            load();
          }
        }, 'Next →')
      )
    );

    const card = h('div', { class: 'card' },
      controls,
      selected.size || lastResults ? bulkBar() : null,
      data.items.length
        ? h('div', { class: 'table-wrap' },
            h('table', {},
              h('thead', {},
                h('tr', {},
                  h('th', {}, all),
                  ['Key', 'Title', 'Status', 'Priority', 'Due', 'Assignees', 'Updated']
                    .map((c) => h('th', {}, c))
                )
              ),
              h('tbody', {}, rows)
            )
          )
        : h('div', { class: 'empty' }, 'No tasks match these filters.'),
      pager
    );

    const active = document.activeElement;
    const keepSearch = active?.type === 'search';
    wrap.replaceChildren(card);

    if (keepSearch) {
      const s = wrap.querySelector('input[type=search]');
      s.focus();
      s.setSelectionRange(s.value.length, s.value.length);
    }
  }

  function bulkBar() {
    const valueInput = bulk.type === 'status'
      ? h('select', {
          onchange: (e) => { bulk.status = e.target.value; }
        },
          Object.entries(STATUS).map(([k, v]) =>
            h('option', {
              value: k,
              selected: k === bulk.status
            }, v)
          )
        )
      : bulk.type === 'due_date'
        ? h('input', {
            type: 'date',
            value: bulk.due,
            onchange: (e) => { bulk.due = e.target.value; }
          })
        : h('select', {
            onchange: (e) => { bulk.userId = Number(e.target.value); }
          },
            me.users.map((u) =>
              h('option', {
                value: u.id,
                selected: u.id === bulk.userId
              }, u.name)
            )
          );

    const kind = h('select', {
      onchange: (e) => {
        bulk.type = e.target.value;
        lastResults = null;
        refresh();
      }
    },
      [
        ['status', 'Move to status'],
        ['assign_add', 'Add assignee'],
        ['assign_remove', 'Remove assignee'],
        ['due_date', 'Set due date']
      ].map(([v, l]) =>
        h('option', {
          value: v,
          selected: v === bulk.type
        }, l)
      )
    );

    const results = lastResults && h('div', {},
      h('b', {}, `${lastResults.succeeded} succeeded, ${lastResults.failed} rejected`),
      h('ul', { class: 'results' },
        lastResults.results.map((r) =>
          h('li', {
            class: r.ok ? 'ok' : 'fail'
          }, `${r.key || `#${r.id}`}: ${r.ok ? '✓' : '✗'} ${r.message}`)
        )
      )
    );

    return h('div', { class: 'bulkbar' },
      selected.size
        ? h('div', { class: 'row' },
            h('b', {}, `${selected.size} selected`),
            kind,
            valueInput,
            h('button', {
              class: 'primary',
              onclick: applyBulk
            }, 'Apply to selected'),
            h('button', {
              onclick: () => {
                selected.clear();
                lastResults = null;
                refresh();
              }
            }, 'Clear selection')
          )
        : h('div', { class: 'row' },
            h('b', {}, 'Result of last bulk action'),
            h('button', {
              class: 'right',
              onclick: () => {
                lastResults = null;
                refresh();
              }
            }, 'Dismiss')
          ),
      results
    );
  }

  const refresh = () => load();

  async function applyBulk() {
    const t = bulk.type;
    const action = t === 'status'
      ? { type: 'status', status: bulk.status }
      : t === 'due_date'
        ? { type: 'due_date', dueDate: bulk.due || null }
        : {
            type: 'assignee',
            mode: t === 'assign_add' ? 'add' : 'remove',
            userId: bulk.userId
          };

    try {
      lastResults = await api('POST', '/api/tasks/bulk', {
        ids: [...selected],
        action
      });
      selected.clear();
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  await load();
  return wrap;
}

// ---------- task detail ----------
function describeEvent(e) {
  const f = (v) => (v == null || v === '' ? 'empty' : v);
  const label = { due_date: 'due date', blockers: 'blocked by' }[e.field] || e.field;

  switch (e.type) {
    case 'created': return `created the task “${e.newValue}”`;
    case 'assigned': return `assigned ${e.newValue}`;
    case 'unassigned': return `unassigned ${e.oldValue}`;
    case 'comment': return 'commented';
    default:
      return e.field === 'blockers'
        ? `set blocked-by to ${e.newValue || 'nothing'} (was ${e.oldValue || 'nothing'})`
        : e.field === 'status'
          ? `changed status from ${STATUS[e.oldValue]} to ${STATUS[e.newValue]}`
          : e.field === 'description'
            ? 'edited the description'
            : `changed ${label} from “${f(e.oldValue)}” to “${f(e.newValue)}”`;
  }
}

async function viewTask(id) {
  const [{ task: t }, { items: events }] = await Promise.all([
    api('GET', `/api/tasks/${id}`),
    api('GET', `/api/tasks/${id}/timeline`)
  ]);

  const { members: pm } = await api('GET', `/api/projects/${t.projectId}`);
  const siblings = (await api(
    'GET',
    `/api/tasks?project=${t.projectId}&pageSize=100&includeArchived=1`
  )).items.filter((s) => s.id !== t.id);

  const ro = t.projectArchived;

  const header = h('div', { class: 'card' },
    h('div', { class: 'muted small' },
      h('a', { href: `#/projects/${t.projectId}` }, `${t.projectKey} · ${t.projectName}`),
      ' / ',
      t.key,
      ro && ' (project archived: read-only)'
    ),
    h('div', { class: 'row' },
      h('h1', { style: 'margin:4px 0' }, t.title),
      pill(t.status),
      isMgr() && h('button', {
        class: 'danger right',
        onclick: () => confirm(
          `Delete ${t.key}? Its history is kept but the task disappears from all lists.`
        ) && act(async () => {
          await api('DELETE', `/api/tasks/${t.id}`);
          location.hash = `#/projects/${t.projectId}`;
          toast('Task deleted');
        }, { rerender: false })
      }, 'Delete task')
    )
  );

  const moves = h('div', { class: 'card' },
    h('h2', {}, 'Status'),
    h('div', { class: 'row' },
      ro
        ? h('span', { class: 'muted' }, 'Restore the project to change tasks.')
        : t.allowedTransitions.length
          ? t.allowedTransitions.map((s) =>
              h('button', {
                class: s === 'done' ? 'primary' : '',
                onclick: () => act(
                  () => api('POST', `/api/tasks/${t.id}/status`, { status: s }),
                  { ok: `Moved to ${STATUS[s]}` }
                )
              },
                t.status === 'blocked'
                  ? `Unblock → ${STATUS[s]}`
                  : t.status === 'done'
                    ? 'Reopen → In Progress'
                    : s === 'blocked'
                      ? '⛔ Mark blocked'
                      : `→ ${STATUS[s]}`
              )
            )
          : h('span', { class: 'muted' }, 'No moves available.')
    ),
    t.doneBlockedBy.length
      ? h('p', { class: 'small overdue' }, `Done is unavailable until these are finished: ${t.doneBlockedBy.join(', ')}`)
      : null,
    t.status === 'blocked' && h('p', {
      class: 'small muted'
    }, `Blocked from ${STATUS[t.blockedFrom]}.`)
  );

  const title = h('input', { value: t.title, size: 50, required: true });
  const desc = h('textarea', {}, t.description);
  const pri = h('select', {},
    Object.entries(PRIORITY).map(([k, v]) =>
      h('option', {
        value: k,
        selected: k === t.priority
      }, v)
    )
  );
  const due = h('input', { type: 'date', value: t.dueDate || '' });

  const edit = h('form', {
    class: 'card',
    onsubmit: (e) => {
      e.preventDefault();
      act(
        () => api('PATCH', `/api/tasks/${t.id}`, {
          title: title.value,
          description: desc.value,
          priority: pri.value,
          dueDate: due.value || null
        }),
        { ok: 'Saved' }
      );
    }
  },
    h('h2', {}, 'Details'),
    h('label', { class: 'field' }, 'Title', title),
    h('br'),
    h('label', { class: 'field' }, 'Description', desc),
    h('br'),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, 'Priority', pri),
      h('label', { class: 'field' }, 'Due date', due),
      !ro && h('button', {
        class: 'primary',
        style: 'align-self:flex-end'
      }, 'Save changes')
    )
  );

  if (ro) edit.querySelectorAll('input,select,textarea').forEach((x) => { x.disabled = true; });

  const assignChecks = pm.map((m) =>
    h('label', { class: 'check' },
      h('input', {
        type: 'checkbox',
        value: m.id,
        checked: t.assignees.some((a) => a.id === m.id),
        disabled: ro
      }),
      m.name
    )
  );

  const assign = h('div', { class: 'card' },
    h('h2', {}, 'Assignees'),
    h('div', { class: 'row' }, assignChecks),
    !ro && h('p', {},
      h('button', {
        onclick: () => act(
          () => api('PUT', `/api/tasks/${t.id}/assignees`, {
            assigneeIds: assignChecks
              .filter((l) => l.firstChild.checked)
              .map((l) => Number(l.firstChild.value))
          }),
          { ok: 'Assignees saved' }
        )
      }, 'Save assignees')
    ),
    h('div', { class: 'small muted' }, 'Only members of this project can be assigned.')
  );

  const pick = h('select', {},
    h('option', { value: '' }, 'Add a blocking task…'),
    siblings
      .filter((s) => !t.blockers.some((b) => b.id === s.id))
      .map((s) => h('option', { value: s.id }, `${s.key} ${s.title}`))
  );

  const setBlockers = (ids) =>
    act(
      () => api('PATCH', `/api/tasks/${t.id}`, { blockerIds: ids }),
      { ok: 'Blockers updated' }
    );

  const blockers = h('div', { class: 'card' },
    h('h2', {}, 'Blocked by'),
    t.blockers.length
      ? h('div', {},
          t.blockers.map((b) =>
            h('div', {
              class: 'row',
              style: 'margin:4px 0'
            },
              h('a', { href: `#/tasks/${b.id}` }, b.key),
              b.title,
              pill(b.status),
              !ro && h('button', {
                class: 'small',
                onclick: () => setBlockers(
                  t.blockers.filter((x) => x.id !== b.id).map((x) => x.id)
                )
              }, 'Remove')
            )
          )
        )
      : h('div', { class: 'muted' }, 'Nothing blocks this task.'),
    !ro && h('div', {
      class: 'row',
      style: 'margin-top:8px'
    },
      pick,
      h('button', {
        onclick: () => pick.value && setBlockers([
          ...t.blockers.map((b) => b.id),
          Number(pick.value)
        ])
      }, 'Add')
    )
  );

  const note = h('textarea', {
    placeholder: 'Write a comment…',
    disabled: ro
  });

  const timeline = h('div', { class: 'card' },
    h('h2', {}, 'Timeline'),
    h('div', {
      class: 'small muted'
    }, 'History is permanent: entries cannot be edited or deleted by anyone.'),
    h('ul', { class: 'timeline' },
      events.map((e) =>
        h('li', {
          class: e.type === 'comment' ? 'comment' : ''
        },
          h('div', {},
            h('b', {}, e.actor),
            ' ',
            describeEvent(e),
            ' ',
            h('span', {
              class: 'muted small'
            }, `· ${fmtTime(e.createdAt)}`)
          ),
          e.body && h('div', { class: 'body' }, e.body)
        )
      )
    ),
    !ro && h('div', {},
      note,
      h('p', {},
        h('button', {
          class: 'primary',
          onclick: () => note.value.trim()
            ? act(
                () => api('POST', `/api/tasks/${t.id}/comments`, { body: note.value }),
                { ok: 'Comment added' }
              )
            : toast('Write something first.', 'error')
        }, 'Add comment')
      )
    )
  );

  return h('div', {},
    header,
    moves,
    h('div', { class: 'grid g2' }, edit, h('div', {}, assign, blockers)),
    timeline
  );
}

// ---------- alerts ----------
async function viewAlerts(_, __, data) {
  return h('div', {},
    h('h1', {}, `Overdue alerts (${data.count})`),
    h('p', {
      class: 'muted'
    }, 'Unfinished tasks assigned to you that are past their due date. Dismissing hides an alert until the task’s due date changes.'),
    h('div', { class: 'card' },
      data.items.length
        ? data.items.map((t) =>
            h('div', {
              class: 'row',
              style: 'padding:8px 0;border-bottom:1px solid var(--line)'
            },
              h('a', { href: `#/tasks/${t.id}` }, t.key),
              h('span', {}, t.title),
              pill(t.status),
              h('span', {
                class: 'overdue'
              }, `${t.daysOverdue} day${t.daysOverdue === 1 ? '' : 's'} overdue (due ${fmtDate(t.dueDate)})`),
              h('button', {
                class: 'right',
                onclick: () => act(
                  () => api('POST', `/api/alerts/${t.id}/dismiss`),
                  { ok: 'Alert dismissed' }
                )
              }, 'Dismiss')
            )
          )
        : h('div', { class: 'empty' }, '🎉 No overdue tasks assigned to you.')
    )
  );
}

// ---------- start ----------
(async () => {
  try {
    me.user = (await api('GET', '/api/auth/me')).user;
    me.user ? await boot() : showLogin();
  } catch {
    showLogin();
  }
})();
