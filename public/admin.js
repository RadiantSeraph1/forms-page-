const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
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
  loadFields();
}

// ---------- Submissions ----------
async function loadSubmissions() {
  const { fields, submissions } = await api('/api/admin/submissions');
  $('sub-count').textContent = `${submissions.length} submission${submissions.length === 1 ? '' : 's'}`;
  const head = el('tr', {}, el('th', { textContent: '#' }), el('th', { textContent: 'Submitted (UTC)' }),
    ...fields.map((f) => el('th', { textContent: f.label })), el('th'));
  const rows = submissions.map((s) => {
    const del = el('button', { className: 'danger', type: 'button', textContent: 'Delete' });
    del.onclick = async () => {
      if (!confirm(`Delete submission #${s.id}?`)) return;
      await api(`/api/admin/submissions/${s.id}`, { method: 'DELETE' });
      toast('Deleted');
      loadSubmissions();
    };
    return el('tr', {}, el('td', { textContent: s.id }), el('td', { textContent: s.created_at }),
      ...fields.map((f) => el('td', { textContent: s.data[f.key] ?? '' })), el('td', {}, del));
  });
  if (!rows.length) rows.push(el('tr', {}, el('td', { colSpan: fields.length + 3, textContent: 'No submissions yet.' })));
  $('sub-table').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
}

// ---------- Fields & pages ----------
async function loadFields() {
  const { pages, fields } = await api('/api/form');

  $('page-list').replaceChildren(...pages.map((p) => {
    const title = el('input', { type: 'text', value: p.title, placeholder: 'Title' });
    const desc = el('input', { type: 'text', value: p.description, placeholder: 'Description' });
    const save = el('button', { type: 'button', className: 'primary', textContent: 'Save' });
    save.onclick = async () => {
      try {
        await api(`/api/admin/pages/${p.page}`, { method: 'PUT', body: JSON.stringify({ title: title.value, description: desc.value }) });
        toast('Page saved');
      } catch (e) { toast(e.message); }
    };
    return el('div', { className: 'page-edit' }, el('strong', { textContent: `Page ${p.page}` }), title, desc, save);
  }));

  const header = el('div', { className: 'edit-row' },
    el('strong', { textContent: 'Page / key' }), el('strong', { textContent: 'Label' }),
    el('strong', { textContent: 'Placeholder' }), el('strong', { textContent: 'Required' }), el('span'));
  $('field-list').replaceChildren(header, ...fields.map((f) => {
    const label = el('input', { type: 'text', value: f.label });
    const ph = el('input', { type: 'text', value: f.placeholder });
    const req = el('input', { type: 'checkbox', checked: f.required });
    const save = el('button', { type: 'button', className: 'primary', textContent: 'Save' });
    save.onclick = async () => {
      try {
        await api(`/api/admin/fields/${f.id}`, { method: 'PUT', body: JSON.stringify({ label: label.value, placeholder: ph.value, required: req.checked }) });
        toast('Field saved');
        loadSubmissions(); // table headers use labels
      } catch (e) { toast(e.message); }
    };
    return el('div', { className: 'edit-row' },
      el('span', { className: 'key', textContent: `P${f.page} · ${f.key} (${f.type})` }),
      label, ph, el('label', { style: 'margin:0;font-weight:400' }, req, ' required'), save);
  }));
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

document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    $('tab-subs').classList.toggle('hidden', b.dataset.tab !== 'subs');
    $('tab-fields').classList.toggle('hidden', b.dataset.tab !== 'fields');
  };
});

fetch('/api/admin/me').then((r) => (r.ok ? showDash() : showLogin()));
