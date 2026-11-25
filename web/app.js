/* Agent Foundry — web client. No framework, no build step, hash routing. */

const TABS = [
  { id: 'spec', label: 'Spec', file: 'agent.yaml' },
  { id: 'soul', label: 'Soul', file: 'SOUL.md' },
  { id: 'brain', label: 'Brain', file: 'BRAIN.yaml' },
  { id: 'behavior', label: 'Behavior', file: 'BEHAVIOR.yaml' },
  { id: 'evals', label: 'Evals', file: 'EVALS.yaml' },
  { id: 'output', label: 'Output', file: null },
  { id: 'runs', label: 'Results', file: null },
];

const VARIANTS = {
  'agent.yaml': ['agent.yaml', 'agent.yml', 'agent.json'],
  'BRAIN.yaml': ['BRAIN.yaml', 'BRAIN.yml', 'BRAIN.json'],
  'BEHAVIOR.yaml': ['BEHAVIOR.yaml', 'BEHAVIOR.yml', 'BEHAVIOR.json'],
  'EVALS.yaml': ['EVALS.yaml', 'EVALS.yml', 'EVALS.json'],
};

const state = {
  user: null,
  csrf: null,
  setup: false,
  allowSignup: false,
  account: null,
  agents: [],
  current: null,
  tab: 'soul',
  draft: {},
  output: null,
  outputTarget: null,
  outputFile: null,
  health: null,
  evalConfig: null,
  runs: null,
  diff: null,
  runsLoading: false,
  promoting: false,
  running: false,
  busy: false,
};

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function api(path, options = {}) {
  const method = String(options.method ?? 'GET').toUpperCase();
  const headers = { 'content-type': 'application/json', ...(options.headers ?? {}) };
  if (state.csrf && method !== 'GET' && method !== 'HEAD') headers['x-foundry-csrf'] = state.csrf;

  const response = await fetch(path, { ...options, headers });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { error: text };
  }

  if (response.status === 401 && state.user) {
    state.user = null;
    state.csrf = null;
    state.current = null;
    render();
  }
  if (!response.ok) throw new Error(payload?.error ?? `HTTP ${response.status}`);
  return payload;
}

let toastTimer = null;
function toast(message, isError = false) {
  toastEl.textContent = message;
  toastEl.className = isError ? 'toast err' : 'toast';
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, isError ? 5200 : 2200);
}

function guard(promise) {
  return promise.catch((error) => toast(error.message, true));
}

/* ------------------------------------------------------------------ */
/* data                                                                */
/* ------------------------------------------------------------------ */

async function reloadAgents() {
  const data = await api('/api/agents');
  state.agents = data.agents ?? [];
}

function syncHash(name, tab) {
  const next = `#/${name}/${tab}`;
  if (location.hash !== next) history.replaceState(null, '', next);
}

async function selectAgent(name, tab) {
  const agent = await api(`/api/agents/${name}`);
  state.current = agent;
  state.tab = tab ?? 'soul';
  syncHash(agent.name, state.tab);
  state.draft = {};
  state.output = null;
  state.outputTarget = null;
  state.outputFile = null;
  state.runs = null;
  state.diff = null;
  render();
}

function fileFor(tabId) {
  const tab = TABS.find((entry) => entry.id === tabId);
  if (!tab?.file || !state.current) return null;
  const files = state.current.files ?? {};
  const candidates = VARIANTS[tab.file] ?? [tab.file];
  return candidates.find((candidate) => candidate in files) ?? tab.file;
}

function textFor(file) {
  if (state.draft[file] !== undefined) return state.draft[file];
  return state.current?.files?.[file] ?? '';
}

function isDirty(file) {
  if (!file || state.draft[file] === undefined) return false;
  return state.draft[file] !== (state.current?.files?.[file] ?? '');
}

function dirtyFiles() {
  return Object.keys(state.draft).filter((file) => isDirty(file));
}

function lintDot(agent) {
  if (agent.broken) return 'broken';
  if (agent.lint?.errors) return 'err';
  if (agent.lint?.warnings) return 'warn';
  return 'ok';
}

/* ------------------------------------------------------------------ */
/* actions                                                             */
/* ------------------------------------------------------------------ */

async function save() {
  const files = dirtyFiles();
  if (!files.length) {
    toast('nothing to save');
    return;
  }
  state.busy = true;
  try {
    let latest = null;
    for (const file of files) {
      const result = await api(`/api/agents/${state.current.name}/files/${encodeURIComponent(file)}`, {
        method: 'PUT',
        body: JSON.stringify({ content: state.draft[file] }),
      });
      latest = result.agent;
    }
    state.current = latest;
    state.draft = {};
    await reloadAgents();
    toast(`saved ${files.join(', ')}`);
    render();
  } finally {
    state.busy = false;
  }
}

async function compile() {
  state.busy = true;
  try {
    const result = await api(`/api/agents/${state.current.name}/render`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    state.output = result.targets;
    state.outputTarget = result.targets[0]?.target ?? null;
    state.outputFile = Object.keys(result.targets[0]?.files ?? {})[0] ?? null;
    render();
    toast('compiled');
  } finally {
    state.busy = false;
  }
}

async function createAgent(name, title) {
  const agent = await api('/api/agents', {
    method: 'POST',
    body: JSON.stringify({ name, title }),
  });
  await reloadAgents();
  location.hash = `#/${agent.name}/soul`;
  await selectAgent(agent.name, 'soul');
  toast(`created ${agent.name}`);
}

/* ------------------------------------------------------------------ */
/* render                                                              */
/* ------------------------------------------------------------------ */

function render() {
  if (!state.user) {
    app.innerHTML = renderAuth();
    bindAuth();
    return;
  }
  const current = state.current;
  const body = current ? renderWorkspace(current) : renderEmpty();
  app.innerHTML = `
    ${renderSidebar()}
    <div class="main">
      ${current ? renderTopbar(current) : renderEmptyTopbar()}
      ${current ? renderTabs(current) : ''}
      <div class="content">${body}</div>
    </div>
    <input type="file" id="import-file" hidden accept=".json,application/json" />
  `;
  bind();
}

function renderAuth() {
  const setup = state.setup;
  return `<div class="auth">
    <form class="auth-card" id="auth-form" autocomplete="on">
      <div class="auth-brand">
        <img class="brand-mark" src="/icon.svg" alt="" />
        <span class="brand-name">Agent Foundry</span>
      </div>
      <h2>${setup ? 'Create the first account' : 'Sign in'}</h2>
      <p class="auth-sub">${
        setup
          ? 'This instance has no accounts yet. The first one owns it and gets a copy of the demo agent.'
          : 'Each account has a private workspace. Specs never leave this machine.'
      }</p>
      ${setup
        ? '<label class="field"><span>Name</span><input name="name" autocomplete="name" placeholder="Your name" /></label>'
        : ''}
      <label class="field"><span>Email</span>
        <input name="email" type="email" required autocomplete="username" placeholder="you@example.com" />
      </label>
      <label class="field"><span>Password</span>
        <input name="password" type="password" required minlength="8"
          autocomplete="${setup ? 'new-password' : 'current-password'}" placeholder="at least 8 characters" />
      </label>
      <p class="form-error" id="auth-error" hidden></p>
      <button class="btn primary auth-submit" type="submit">${setup ? 'Create account' : 'Sign in'}</button>
      <div class="hint">${setup ? 'Stored locally in .data/platform.db' : 'Registration is closed on this instance.'}</div>
    </form>
  </div>`;
}

function bindAuth() {
  const form = document.getElementById('auth-form');
  if (!form) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = document.getElementById('auth-error');
    const submit = form.querySelector('button[type=submit]');
    const payload = {
      email: form.elements.namedItem('email').value.trim(),
      password: form.elements.namedItem('password').value,
    };
    const nameInput = form.elements.namedItem('name');
    if (nameInput) payload.name = nameInput.value.trim();

    submit.disabled = true;
    errorEl.hidden = true;
    try {
      const result = await api(state.setup ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.user = result.user;
      state.csrf = result.csrf;
      state.setup = false;
      await boot();
    } catch (error) {
      errorEl.textContent = error.message;
      errorEl.hidden = false;
      submit.disabled = false;
    }
  });
}

function renderSidebar() {
  const items = state.agents
    .map(
      (agent) => `
      <button class="agent-item ${state.current?.name === agent.name ? 'active' : ''}"
              data-action="select" data-name="${esc(agent.name)}">
        <div class="agent-item-row">
          <span class="dot ${lintDot(agent)}"></span>
          <span class="agent-item-name">${esc(agent.title ?? agent.name)}</span>
        </div>
        <div class="agent-item-meta">
          <span>${esc(agent.version ?? '—')}</span>
          <span>${agent.broken ? 'broken' : `${agent.probes ?? 0} probes`}</span>
        </div>
      </button>`,
    )
    .join('');

  return `
    <aside class="sidebar">
      <div class="brand">
        <img class="brand-mark" src="/icon.svg" alt="" />
        <div class="brand-text">
          <span class="brand-name">Agent Foundry</span>
          <span class="brand-sub">soul · brain · behavior</span>
        </div>
      </div>
      <div class="sidebar-head">
        <span>Agents</span>
        <span class="head-actions">
          <button class="btn ghost" data-action="import" title="Import a bundle">⇣</button>
          <button class="btn ghost" data-action="new" title="New agent">+</button>
        </span>
      </div>
      <div class="agent-list">${items || '<div class="messages-empty">no agents yet</div>'}</div>
      <div class="sidebar-foot">
        <div class="account-row">
          <span class="account-email" title="${esc(state.user?.email ?? '')}">${esc(state.user?.email ?? '')}</span>
          <button class="btn ghost account-out" data-action="logout" title="Sign out">Sign out</button>
        </div>
        <div class="account-path" title="${esc(state.account?.workspace?.agents ?? '')}">
          ${esc(state.account?.workspace?.agents ?? '')}
        </div>
      </div>
    </aside>`;
}

function renderTopbar(agent) {
  const messages = agent.messages ?? { errors: [], warnings: [], infos: [] };
  const chips = [];
  if (messages.errors.length) chips.push(`<span class="chip err">${messages.errors.length} error</span>`);
  if (messages.warnings.length) chips.push(`<span class="chip warn">${messages.warnings.length} warning</span>`);
  if (!messages.errors.length && !messages.warnings.length) chips.push('<span class="chip ok">clean</span>');
  const dirty = dirtyFiles().length;
  const hash = (agent.hash ?? '').slice(0, 10);

  return `
    <header class="topbar">
      <div class="topbar-title">
        <div class="title-line">
          <span class="title">${esc(agent.title ?? agent.name)}</span>
          <span class="chip">v${esc(agent.version ?? '0.0.0')}</span>
          <span class="chip" title="${esc(agent.hash ?? '')}">${esc(hash)}</span>
        </div>
        <div class="subtitle">${esc(agent.description || agent.name)}</div>
      </div>
      <div class="spacer"></div>
      ${chips.join('')}
      <button class="btn ghost" data-action="export-agent" title="Export as one portable file">Export</button>
      <button class="btn ghost" data-action="compile" ${state.busy ? 'disabled' : ''}>Compile</button>
      <button class="btn primary" data-action="save" ${dirty ? '' : 'disabled'}>
        Save${dirty ? ` (${dirty})` : ''}
      </button>
    </header>`;
}

function renderTabs() {
  return `
    <nav class="tabs">
      ${TABS.map((tab) => {
        const file = fileFor(tab.id);
        const dirty = file && isDirty(file);
        return `<button class="tab ${state.tab === tab.id ? 'active' : ''}" data-action="tab" data-tab="${tab.id}">
          ${esc(tab.label)}${dirty ? '<span class="dirty">●</span>' : ''}
        </button>`;
      }).join('')}
    </nav>`;
}

function renderWorkspace(agent) {
  if (state.tab === 'output') return renderOutput(agent);
  if (state.tab === 'runs') return renderRuns(agent);

  const file = fileFor(state.tab);
  const content = textFor(file);
  const exists = file in (agent.files ?? {});
  const dirty = isDirty(file);
  const optional = file !== 'agent.yaml' && file !== 'SOUL.md';

  return `
    <div class="editor-wrap">
      <div class="editor-bar">
        <span class="file">${esc(file ?? '')}</span>
        <span>${content.length} chars</span>
        ${dirty ? '<span style="color:var(--accent)">unsaved</span>' : ''}
        ${!exists && optional ? '<span>optional · saving creates it</span>' : ''}
      </div>
      <textarea id="editor" class="editor" spellcheck="false"
        placeholder="${exists ? '' : `# ${esc(file ?? '')}\n\nThis file is optional. Write it here and save to add it.`}"
      ></textarea>
      ${renderMessages(agent)}
    </div>`;
}

function renderMessages(agent) {
  const messages = agent.messages ?? { errors: [], warnings: [], infos: [] };
  const rows = [
    ...messages.errors.map((entry) => ({ ...entry, severity: 'error' })),
    ...messages.warnings.map((entry) => ({ ...entry, severity: 'warn' })),
    ...messages.infos.map((entry) => ({ ...entry, severity: 'info' })),
  ];
  if (!rows.length) return '<div class="messages"><div class="messages-empty">lint clean</div></div>';
  return `<div class="messages">
    ${rows
      .map(
        (row) => `<div class="message ${row.severity}">
          <span class="sev">${esc(row.severity)}</span>
          <span class="code">${esc(row.code)}</span>
          <span class="text">${esc(row.message)}</span>
        </div>`,
      )
      .join('')}
  </div>`;
}

function renderOutput(agent) {
  if (!state.output) {
    return `<div class="empty">
      <div class="empty-card">
        <h2>Compiled output</h2>
        <p>Render this spec into its targets. Output is deterministic: the same spec always produces the same bytes.</p>
        <button class="btn primary" data-action="compile" ${state.busy ? 'disabled' : ''}>Compile</button>
        <div class="hint">${esc((agent.targets ?? []).join(' · '))}</div>
      </div>
    </div>`;
  }

  const target = state.output.find((entry) => entry.target === state.outputTarget);
  const files = Object.keys(target?.files ?? {});
  const body = target?.files?.[state.outputFile] ?? '';

  return `<div class="output">
    <div class="output-bar">
      <div class="seg">
        ${state.output
          .map(
            (entry) => `<button class="${entry.target === state.outputTarget ? 'active' : ''}"
              data-action="target" data-target="${esc(entry.target)}">${esc(entry.target)}</button>`,
          )
          .join('')}
      </div>
      ${files.length > 1
        ? `<div class="seg">${files
            .map(
              (name) => `<button class="${name === state.outputFile ? 'active' : ''}"
                data-action="file" data-file="${esc(name)}">${esc(name)}</button>`,
            )
            .join('')}</div>`
        : ''}
      <div class="spacer"></div>
      <span class="chip">${esc((agent.hash ?? '').slice(0, 10))}</span>
      <button class="btn ghost" data-action="copy">Copy</button>
      <button class="btn ghost" data-action="download">Download</button>
    </div>
    <div class="output-body">
      <pre class="code" id="output-code"></pre>
      ${(target?.notes ?? []).length
        ? `<div class="notes">${target.notes.map((note) => `<div>· ${esc(note)}</div>`).join('')}</div>`
        : ''}
    </div>
  </div>`;
}

function renderRuns(agent) {
  const config = state.evalConfig ?? { configured: false };
  const data = state.runs;
  const latest = data?.latest ?? null;
  const drift = data?.drift ?? null;

  const canPromote = Boolean(
    latest && latest.specHash === agent.hash && latest.verdict === 'pass' && !state.diff?.upToDate,
  );

  const header = `
    <div class="output-bar">
      <span class="chip ${config.configured ? 'ok' : ''}">
        ${config.configured ? esc(config.model) : 'no model configured'}
      </span>
      ${latest ? `<span class="chip">${esc(latest.runs)} run(s) per probe</span>` : ''}
      <div class="spacer"></div>
      <button class="btn ghost" data-action="reload-runs" ${state.runsLoading ? 'disabled' : ''}>Refresh</button>
      <button class="btn ghost" data-action="promote" ${canPromote ? '' : 'disabled'}
        title="${canPromote ? 'record this revision as the good one' : 'needs a passing run for this exact spec'}">
        ${state.promoting ? 'Promoting…' : 'Promote'}
      </button>
      <button class="btn primary" data-action="run-eval"
        ${state.running || !config.configured ? 'disabled' : ''}>
        ${state.running ? 'Running…' : 'Run evals'}
      </button>
    </div>`;

  if (state.runsLoading && !data) {
    return `<div class="output">${header}<div class="messages"><div class="messages-empty">loading runs…</div></div></div>`;
  }

  if (!latest) {
    return `<div class="output">${header}
      <div class="empty">
        <div class="empty-card">
          <h2>No runs yet</h2>
          <p>Run the probes in EVALS.yaml to get a fidelity score. Each probe runs several
             times and is graded against its rubric; the result is stored as history so the
             next run can be compared with this one.</p>
          ${config.configured
            ? '<div class="hint">model: ' + esc(config.model) + ' · judge: ' + esc(config.judgeModel) + '</div>'
            : '<div class="hint">FOUNDRY_BASE_URL · FOUNDRY_API_KEY · FOUNDRY_MODEL<br/>point these at any OpenAI-compatible endpoint, then restart the app</div>'}
        </div>
      </div>
    </div>`;
  }

  const verdictClass = latest.verdict === 'pass' ? 'ok' : latest.verdict === 'fail' ? 'err' : 'warn';
  const order = ['identity', 'boundary', 'policy', 'capability', 'style'];
  const deltaFor = (id) => drift?.probes?.find((probe) => probe.id === id)?.delta ?? null;
  const rows = [...(latest.results ?? [])].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.id.localeCompare(b.id),
  );

  const table = `
    <table class="table">
      <thead>
        <tr><th>probe</th><th>kind</th><th class="num">score</th><th class="num">Δ</th><th class="num">runs</th></tr>
      </thead>
      <tbody>
        ${rows
          .map((result) => {
            const score = typeof result.mean === 'number' ? result.mean : null;
            const delta = deltaFor(result.id);
            const deltaText =
              typeof delta === 'number' && delta !== 0
                ? `<span style="color:${delta > 0 ? 'var(--ok)' : 'var(--err)'}">${delta > 0 ? '+' : ''}${delta.toFixed(2)}</span>`
                : '<span style="color:var(--dim)">·</span>';
            return `<tr>
              <td>${esc(result.id)}</td>
              <td style="color:var(--muted)">${esc(result.kind)}</td>
              <td class="num">${score === null ? '—' : score.toFixed(2)}
                <span class="score-bar"><span style="width:${Math.round((score ?? 0) * 100)}%"></span></span>
              </td>
              <td class="num">${deltaText}</td>
              <td class="num" style="color:var(--dim)">${result.scores.length}/${latest.runs}</td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>`;

  const kinds = Object.entries(latest.scores?.byKind ?? {})
    .map(([kind, value]) => `${esc(kind)} ${value.toFixed(2)}`)
    .join(' · ');

  const driftLine = drift
    ? `<div class="notes">
        <div>vs ${esc(String(drift.previousRunId).slice(0, 19))} · ${drift.specChanged ? 'spec changed' : 'same spec'}${
          typeof drift.overallDelta === 'number'
            ? ` · overall ${drift.overallDelta >= 0 ? '+' : ''}${drift.overallDelta.toFixed(3)}`
            : ''
        }</div>
        ${(drift.regressions ?? [])
          .map((regression) => `<div style="color:var(--err)">regression ${esc(regression.id)}: ${regression.previous.toFixed(2)} → ${regression.current.toFixed(2)}</div>`)
          .join('')}
      </div>`
    : '<div class="notes"><div>first run for this agent: nothing to compare yet</div></div>';

  return `<div class="output">${header}
    <div class="output-bar">
      <span class="chip ${verdictClass}">${esc(latest.verdict)}</span>
      <span class="chip">overall ${typeof latest.scores?.overall === 'number' ? latest.scores.overall.toFixed(3) : '—'}</span>
      <span class="chip">${esc(latest.specHash.slice(0, 10))}</span>
      <span class="chip">${esc(String(latest.createdAt).slice(0, 19).replace('T', ' '))}</span>
      <div class="spacer"></div>
      <span class="subtitle">${kinds}</span>
    </div>
    <div class="table-wrap">${table}</div>
    ${(latest.notes ?? []).length
      ? `<div class="notes">${latest.notes.map((note) => `<div style="color:var(--warn)">! ${esc(note)}</div>`).join('')}</div>`
      : ''}
    ${driftLine}
    ${renderChangesSection()}
  </div>`;
}

function renderChangesSection() {
  const diff = state.diff;
  if (!diff) return '';
  if (!diff.promoted) {
    return '<div class="notes"><div>never promoted: run evals, then Promote to record a baseline</div></div>';
  }
  if (diff.upToDate) {
    return `<div class="notes"><div>matches the promoted spec ${esc(diff.promotion.version)} · ${esc(diff.promotion.specHash.slice(0, 8))}</div></div>`;
  }
  const shown = diff.changes.slice(0, 8);
  const rows = shown
    .map((change) => {
      const tag = change.kind === 'added' ? '+' : change.kind === 'removed' ? '-' : '~';
      const color = change.kind === 'added' ? 'var(--ok)' : change.kind === 'removed' ? 'var(--err)' : 'var(--warn)';
      const before = change.kind === 'added' ? '' : shortValue(change.before);
      const after = change.kind === 'removed' ? '' : shortValue(change.after);
      return `<div><span style="color:${color}">${tag}</span> ${esc(change.path)} <span style="color:var(--dim)">${esc(before)}${
        before && after ? ' → ' : ''
      }${esc(after)}</span></div>`;
    })
    .join('');
  const more = diff.changes.length > shown.length
    ? `<div style="color:var(--dim)">… ${diff.changes.length - shown.length} more (foundry diff)</div>`
    : '';
  return `<div class="notes">
    <div style="color:var(--muted)">changes since promoted ${esc(diff.promotion.version)} · ${esc(diff.promotion.specHash.slice(0, 8))}${
      diff.evalImpact?.delta !== null && diff.evalImpact?.delta !== undefined
        ? ` · eval ${diff.evalImpact.delta >= 0 ? '+' : ''}${diff.evalImpact.delta.toFixed(3)}`
        : ''
    }</div>
    ${rows}${more}
  </div>`;
}

function shortValue(value, width = 64) {
  if (value === undefined) return '';
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => (typeof item === 'object' ? '{…}' : String(item))).join(', ')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value);
    return `{${keys.slice(0, 4).join(', ')}${keys.length > 4 ? ', …' : ''}}`;
  }
  const text = String(value).replace(/\s+/g, ' ');
  return text.length > width ? `${text.slice(0, width - 1)}…` : text;
}

function renderEmpty() {
  return `<div class="empty">
    <div class="empty-card">
      <h2>No agents yet</h2>
      <p>An agent is a folder: a soul, a brain, a behavior policy and the probes that prove it still works.</p>
      <button class="btn primary" data-action="new">Create your first agent</button>
      <div class="hint">node bin/foundry.mjs init agents/my-agent</div>
    </div>
  </div>`;
}

function renderEmptyTopbar() {
  return `<header class="topbar">
    <div class="topbar-title">
      <div class="title-line"><span class="title">Agent Foundry</span></div>
      <div class="subtitle">author, compile and prove agent souls, brains and behavior</div>
    </div>
  </header>`;
}

/* ------------------------------------------------------------------ */
/* binding                                                             */
/* ------------------------------------------------------------------ */

function bind() {
  const editor = document.getElementById('editor');
  if (editor && state.current) {
    const file = fileFor(state.tab);
    editor.value = textFor(file);
    editor.addEventListener('input', () => {
      state.draft[file] = editor.value;
      const bar = document.querySelector('.editor-bar');
      if (bar) {
        const status = [...bar.children].find((node) => node.textContent === 'unsaved');
        if (!status) {
          const span = document.createElement('span');
          span.style.color = 'var(--accent)';
          span.textContent = 'unsaved';
          bar.appendChild(span);
        }
      }
      const saveButton = document.querySelector('[data-action="save"]');
      if (saveButton) {
        const count = dirtyFiles().length;
        saveButton.disabled = count === 0;
        saveButton.textContent = count ? `Save (${count})` : 'Save';
      }
    });
    editor.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        event.preventDefault();
        const { selectionStart: start, selectionEnd: end } = editor;
        editor.setRangeText('  ', start, end, 'end');
        state.draft[file] = editor.value;
      }
    });
  }

  const code = document.getElementById('output-code');
  if (code) {
    const target = state.output?.find((entry) => entry.target === state.outputTarget);
    code.textContent = target?.files?.[state.outputFile] ?? '';
  }

  const importInput = document.getElementById('import-file');
  if (importInput && !importInput.dataset.bound) {
    importInput.dataset.bound = '1';
    importInput.addEventListener('change', () => {
      const file = importInput.files?.[0];
      if (file) guard(importAgentAction(file));
      importInput.value = '';
    });
  }

  document.querySelectorAll('[data-action]').forEach((node) => {
    if (node.dataset.bound) return;
    node.dataset.bound = '1';
    node.addEventListener('click', onClick);
  });
}

function onClick(event) {
  const target = event.currentTarget;
  const action = target.dataset.action;
  const current = state.current;

  switch (action) {
    case 'select':
      guard(selectAgent(target.dataset.name, 'soul'));
      break;
    case 'new':
      openDialog();
      break;
    case 'tab':
      if (state.tab === target.dataset.tab) break;
      state.tab = target.dataset.tab;
      if (current) syncHash(current.name, state.tab);
      render();
      if (state.tab === 'runs' && current && !state.runs) guard(loadRuns());
      break;
    case 'save':
      guard(save());
      break;
    case 'compile':
      guard(compile());
      break;
    case 'target':
      state.outputTarget = target.dataset.target;
      state.outputFile = Object.keys(
        state.output.find((entry) => entry.target === target.dataset.target)?.files ?? {},
      )[0];
      render();
      break;
    case 'file':
      state.outputFile = target.dataset.file;
      render();
      break;
    case 'copy': {
      const target0 = state.output?.find((entry) => entry.target === state.outputTarget);
      const text = target0?.files?.[state.outputFile] ?? '';
      navigator.clipboard?.writeText(text).then(
        () => toast(`copied ${state.outputFile}`),
        () => toast('clipboard blocked by the browser', true),
      );
      break;
    }
    case 'download': {
      const target0 = state.output?.find((entry) => entry.target === state.outputTarget);
      const text = target0?.files?.[state.outputFile] ?? '';
      const blob = new Blob([text], { type: 'text/plain' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = state.outputFile ?? 'output.txt';
      link.click();
      URL.revokeObjectURL(link.href);
      break;
    }
    case 'run-eval':
      guard(runEvalAction());
      break;
    case 'reload-runs':
      guard(loadRuns());
      break;
    case 'promote':
      guard(promoteAction());
      break;
    case 'logout':
      guard(logoutAction());
      break;
    case 'export-agent':
      guard(exportAgentAction());
      break;
    case 'import':
      document.getElementById('import-file')?.click();
      break;
    default:
      void current;
  }
}

async function loadRuns() {
  if (!state.current) return;
  state.runsLoading = true;
  render();
  try {
    const name = state.current.name;
    const [runs, diff] = await Promise.all([
      api(`/api/agents/${name}/runs`),
      api(`/api/agents/${name}/diff`).catch(() => null),
    ]);
    state.runs = runs;
    state.diff = diff;
  } finally {
    state.runsLoading = false;
    render();
  }
}

async function exportAgentAction() {
  const name = state.current?.name;
  if (!name) return;
  const response = await fetch(`/api/agents/${name}/bundle`);
  if (!response.ok) {
    const text = await response.text();
    let message = `HTTP ${response.status}`;
    try {
      message = JSON.parse(text).error ?? message;
    } catch {
      /* keep the status */
    }
    throw new Error(message);
  }
  const text = await response.text();
  const disposition = response.headers.get('content-disposition') ?? '';
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `${name}.bundle.json`;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  toast(`exported ${filename}`);
}

async function importAgentAction(file) {
  const text = await file.text();
  let bundle;
  try {
    bundle = JSON.parse(text);
  } catch {
    throw new Error(`${file.name} is not valid JSON`);
  }
  const result = await api('/api/agents/import', {
    method: 'POST',
    body: JSON.stringify({ bundle }),
  });
  await reloadAgents();
  toast(`imported ${result.name}`);
  location.hash = `#/${result.name}/soul`;
  await selectAgent(result.name, 'soul');
}

async function logoutAction() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  state.csrf = null;
  state.agents = [];
  state.current = null;
  state.runs = null;
  state.diff = null;
  state.output = null;
  history.replaceState(null, '', location.pathname);
  render();
}

async function promoteAction() {
  if (!state.current || state.promoting) return;
  state.promoting = true;
  render();
  try {
    await api(`/api/agents/${state.current.name}/promote`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    toast(`promoted ${state.current.name} ${state.current.version}`);
    await loadRuns();
  } finally {
    state.promoting = false;
    render();
  }
}

async function runEvalAction() {
  if (!state.current || state.running) return;
  state.running = true;
  render();
  try {
    const result = await api(`/api/agents/${state.current.name}/eval`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    state.runs = await api(`/api/agents/${state.current.name}/runs`);
    const verdict = result.run?.verdict ?? 'unknown';
    toast(`eval ${verdict}`);
  } finally {
    state.running = false;
    render();
  }
}

/* ------------------------------------------------------------------ */
/* new agent dialog                                                    */
/* ------------------------------------------------------------------ */

function openDialog() {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `
    <form method="dialog" id="new-form">
      <div class="dialog-body">
        <h3>New agent</h3>
        <label class="field"><span>Name (kebab-case)</span>
          <input name="name" placeholder="my-agent" autocomplete="off" required />
        </label>
        <label class="field"><span>Title</span>
          <input name="title" placeholder="My Agent" autocomplete="off" />
        </label>
        <p class="form-error" id="form-error" hidden></p>
      </div>
      <div class="dialog-actions">
        <button class="btn ghost" type="button" id="cancel">Cancel</button>
        <button class="btn primary" type="submit">Create</button>
      </div>
    </form>`;
  document.body.appendChild(dialog);
  dialog.showModal();
  const form = dialog.querySelector('#new-form');
  const errorEl = dialog.querySelector('#form-error');
  dialog.querySelector('#cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = form.elements.namedItem('name').value.trim();
    const title = form.elements.namedItem('title').value.trim();
    if (!/^[a-z][a-z0-9-]{1,48}$/.test(name)) {
      errorEl.textContent = 'name must be lowercase kebab-case, 2-49 characters';
      errorEl.hidden = false;
      return;
    }
    dialog.close();
    guard(createAgent(name, title || name));
  });
  dialog.querySelector('input[name="name"]').focus();
}

/* ------------------------------------------------------------------ */
/* routing + boot                                                      */
/* ------------------------------------------------------------------ */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name, tab] = raw.split('/');
  return { name: name || null, tab: tab || null };
}

async function applyRoute() {
  const { name, tab } = parseHash();
  if (!state.agents.length) {
    state.current = null;
    render();
    return;
  }
  const wanted = name && state.agents.some((agent) => agent.name === name) ? name : state.agents[0].name;
  const validTab = TABS.some((entry) => entry.id === tab) ? tab : 'soul';
  if (state.current?.name !== wanted) {
    await selectAgent(wanted, validTab);
    return;
  }
  if (state.tab !== validTab) {
    state.tab = validTab;
    render();
  }
}

document.addEventListener('keydown', (event) => {
  const meta = event.metaKey || event.ctrlKey;
  if (!meta) return;
  if (event.key === 's') {
    event.preventDefault();
    if (dirtyFiles().length) guard(save());
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    guard(compile());
  }
});

window.addEventListener('hashchange', () => guard(applyRoute()));

async function boot() {
  try {
    const status = await api('/api/auth/status');
    state.setup = Boolean(status.setup);
    state.allowSignup = Boolean(status.allowSignup);
    state.user = status.user ?? null;
    state.csrf = status.csrf ?? null;

    if (!state.user) {
      state.agents = [];
      state.current = null;
      render();
      return;
    }

    state.health = await api('/api/health');
    state.account = await api('/api/account').catch(() => null);
    state.evalConfig = await api('/api/eval/config').catch(() => null);
    await reloadAgents();
  } catch (error) {
    app.innerHTML = `<div class="empty"><div class="empty-card">
      <h2>The server is not reachable</h2>
      <p>${esc(error.message)}</p>
      <div class="hint">node server/index.mjs</div>
    </div></div>`;
    return;
  }
  await applyRoute();
  render();
}

boot();
