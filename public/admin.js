const $ = (id) => document.getElementById(id);
const TYPES = ['text', 'tel', 'date', 'email', 'number'];
const ICON_NAMES = ['text', 'user', 'id', 'hash', 'star', 'clock', 'calendar', 'phone', 'mail', 'lock', 'team', 'home', 'pin', 'globe'];

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
function option(value, label, selected) {
  return el('option', { value, textContent: label, selected: !!selected });
}
function select(options, value, cls) {
  const s = el('select', { className: cls || '' });
  for (const o of options) s.append(option(o, o, o === value));
  return s;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, 2000);
}

async function api(url, opts = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  if (res.status === 401 && !url.endsWith('/login')) { showLogin(); throw new Error('Not logged in'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Request failed');
  return json;
}

function showLogin() {
  $('login-view').classList.remove('hidden');
  $('dash-view').classList.add('hidden');
}
function showDash() {
  $('login-view').classList.add('hidden');
  $('dash-view').classList.remove('hidden');
  loadSubmissions();
  loadBuilder();
}

// ---------- Submissions ----------
function statusBadge(s, pages) {
  if (s.status === 'completed') return el('span', { className: 'badge-pill done', textContent: 'Completed' });
  const page = pages.find((p) => p.page === s.last_page);
  return el('span', { className: 'badge-pill progress', textContent: `In progress: page ${s.last_page} of ${pages.length}`, title: page ? `Saved up to "${page.title}"` : '' });
}

async function loadSubmissions() {
  const { pages, fields, submissions } = await api('/api/admin/submissions');
  const filter = $('status-filter').value;
  const shown = submissions.filter((s) => filter === 'all' || s.status === filter);
  const done = submissions.filter((s) => s.status === 'completed').length;
  $('sub-count').textContent = `${submissions.length} total · ${done} completed · ${submissions.length - done} in progress`;
  const head = el('tr', {}, el('th', { textContent: '#' }), el('th', { textContent: 'Status' }),
    el('th', { textContent: 'Last updated (UTC)' }),
    ...fields.map((f) => el('th', { textContent: f.label })), el('th'));
  const rows = shown.map((s) => {
    const del = el('button', { className: 'danger', type: 'button', textContent: 'Delete' });
    del.onclick = async () => {
      if (!confirm(`Delete submission #${s.id}?`)) return;
      await api(`/api/admin/submissions/${s.id}`, { method: 'DELETE' });
      toast('Deleted');
      loadSubmissions();
    };
    return el('tr', {}, el('td', { textContent: s.id }), el('td', {}, statusBadge(s, pages)),
      el('td', { textContent: s.updated_at }),
      ...fields.map((f) => el('td', { textContent: s.data[f.key] ?? '' })), el('td', {}, del));
  });
  if (!rows.length) rows.push(el('tr', {}, el('td', { colSpan: fields.length + 4, textContent: 'No submissions yet.' })));
  $('sub-table').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
}

// Auto-refresh while the submissions tab is visible
setInterval(() => {
  if (!$('dash-view').classList.contains('hidden') && !$('tab-subs').classList.contains('hidden') && !document.hidden) {
    loadSubmissions().catch(() => {});
  }
}, 5000);

// ---------- Form builder ----------
function iconPicker(value) {
  const wrap = el('div', { className: 'inp', style: 'position:relative' });
  let preview = window.icon(value || 'text');
  preview.style.cssText = 'position:absolute;left:10px;width:18px;height:18px;color:#7a8089;pointer-events:none';
  const sel = select(ICON_NAMES, value || 'text');
  sel.style.paddingLeft = '34px';
  sel.onchange = () => { const n = window.icon(sel.value); preview.replaceWith(n); n.style.cssText = preview.style.cssText; preview = n; };
  wrap.append(preview, sel);
  wrap._value = () => sel.value;
  return wrap;
}

function fieldCard(f, pages) {
  const review = Math.max(...pages.map((p) => p.page));
  const contentPages = pages.filter((p) => p.page !== review);
  const label = el('input', { type: 'text', value: f.label });
  const ph = el('input', { type: 'text', value: f.placeholder });
  const type = select(TYPES, f.type);
  const icon = iconPicker(f.icon);
  const pageSel = el('select');
  for (const p of contentPages) pageSel.append(option(p.page, `Page ${p.page}: ${p.title}`, p.page === f.page));
  const req = el('input', { type: 'checkbox', checked: f.required });

  const grid = el('div', { className: 'grid' },
    el('div', {}, el('label', { textContent: 'Label' }), label),
    el('div', {}, el('label', { textContent: 'Placeholder' }), ph),
    el('div', {}, el('label', { textContent: 'Type' }), type),
    el('div', {}, el('label', { textContent: 'Icon' }), icon),
    el('div', {}, el('label', { textContent: 'Page' }), pageSel));

  const save = el('button', { type: 'button', className: 'primary small', textContent: 'Save' });
  save.onclick = async () => {
    try {
      await api(`/api/admin/fields/${f.id}`, { method: 'PUT', body: JSON.stringify({
        label: label.value, placeholder: ph.value, required: req.checked,
        type: type.value, icon: icon._value(), page: Number(pageSel.value),
      }) });
      toast('Field saved');
      loadSubmissions();
      loadBuilder();
    } catch (e) { toast(e.message); }
  };
  const del = el('button', { type: 'button', className: 'danger', textContent: 'Delete field' });
  del.onclick = async () => {
    if (!confirm(`Delete the field "${f.label}"? Existing answers for it stay in the database but it is removed from the form.`)) return;
    try { await api(`/api/admin/fields/${f.id}`, { method: 'DELETE' }); toast('Field deleted'); loadSubmissions(); loadBuilder(); }
    catch (e) { toast(e.message); }
  };

  const foot = el('div', { className: 'foot' },
    el('label', { className: 'chk' }, req, ' Required'),
    el('div', { className: 'row-actions' }, del, save));

  return el('div', { className: 'fieldcard' },
    el('div', { className: 'meta', textContent: `key: ${f.key}` }), grid, foot);
}

function addFieldBar(pageNum) {
  const label = el('input', { type: 'text', placeholder: 'New field label' });
  const type = select(TYPES, 'text');
  const add = el('button', { type: 'button', className: 'primary small', textContent: '+ Add field' });
  add.onclick = async () => {
    if (!label.value.trim()) { toast('Enter a label'); return; }
    try {
      await api('/api/admin/fields', { method: 'POST', body: JSON.stringify({ page: pageNum, label: label.value, type: type.value }) });
      toast('Field added');
      loadSubmissions();
      loadBuilder();
    } catch (e) { toast(e.message); }
  };
  return el('div', { className: 'addbar' }, label, type, add);
}

function pageBlock(p, pages, fields) {
  const review = Math.max(...pages.map((x) => x.page));
  const isReview = p.page === review;
  const title = el('input', { className: 't', type: 'text', value: p.title });
  const desc = el('input', { type: 'text', value: p.description, placeholder: 'Description' });
  const save = el('button', { type: 'button', className: 'primary small', textContent: 'Save' });
  save.onclick = async () => {
    try { await api(`/api/admin/pages/${p.page}`, { method: 'PUT', body: JSON.stringify({ title: title.value, description: desc.value }) }); toast('Page saved'); loadBuilder(); }
    catch (e) { toast(e.message); }
  };
  const head = el('div', { className: 'head' },
    el('strong', { textContent: `Page ${p.page}${isReview ? ' (Review)' : ''}` }), title, desc, save);
  if (!isReview && review > 2) {
    const del = el('button', { type: 'button', className: 'danger', textContent: 'Delete page' });
    del.onclick = async () => {
      if (!confirm(`Delete "${p.title}" and its fields?`)) return;
      try { await api(`/api/admin/pages/${p.page}`, { method: 'DELETE' }); toast('Page deleted'); loadSubmissions(); loadBuilder(); }
      catch (e) { toast(e.message); }
    };
    head.append(del);
  }

  const block = el('div', { className: 'page-block' }, head);
  if (isReview) {
    block.append(el('p', { className: 'muted', style: 'margin:0', textContent: 'The final page shows a summary of all answers and the Submit button. It has no fields of its own.' }));
  } else {
    for (const f of fields.filter((x) => x.page === p.page)) block.append(fieldCard(f, pages));
    if (!fields.some((x) => x.page === p.page)) block.append(el('p', { className: 'muted', textContent: 'No fields on this page yet.' }));
    block.append(addFieldBar(p.page));
  }
  return block;
}

async function loadBuilder() {
  const { pages, fields } = await api('/api/form');
  $('builder').replaceChildren(...pages.map((p) => pageBlock(p, pages, fields)));
}

// ---------- Wiring ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) });
    $('password').value = '';
    showDash();
  } catch (err) { $('login-error').textContent = err.message; }
});

$('logout').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }); showLogin(); };
$('refresh').onclick = () => loadSubmissions().then(() => toast('Refreshed'));
$('status-filter').onchange = () => loadSubmissions();
$('add-page').onclick = async () => {
  try { await api('/api/admin/pages', { method: 'POST', body: JSON.stringify({ title: 'New Page', description: '' }) }); toast('Page added'); loadBuilder(); }
  catch (e) { toast(e.message); }
};

document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    $('tab-subs').classList.toggle('hidden', b.dataset.tab !== 'subs');
    $('tab-builder').classList.toggle('hidden', b.dataset.tab !== 'builder');
  };
});

fetch('/api/admin/me').then((r) => (r.ok ? showDash() : showLogin()));
