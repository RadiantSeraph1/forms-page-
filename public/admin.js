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

const PAGE = document.body.dataset.mode || 'normal'; // 'normal' | 'super'
let role = null;

function showLogin() {
  $('login-view').classList.remove('hidden');
  $('dash-view').classList.add('hidden');
}
function applyRole() {
  if (PAGE !== 'super') return;
  const isSuper = role === 'super';
  document.querySelectorAll('.tabs [data-tab="builder"], .tabs [data-tab="appearance"]').forEach((b) => b.classList.toggle('hidden', !isSuper));
  const note = $('role-note'); if (note) note.classList.toggle('hidden', isSuper);
  if (!isSuper) document.querySelector('.tabs [data-tab="subs"]')?.click();
}
function showDash() {
  $('login-view').classList.add('hidden');
  $('dash-view').classList.remove('hidden');
  applyRole();
  loadSubmissions();
  if (PAGE === 'super' && role === 'super') loadBuilder();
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

// ---------- Appearance ----------
function readImage(file, cb) {
  if (!file) return;
  if (!/^image\//.test(file.type)) { toast('Please choose an image file'); return; }
  if (file.size > 3.5 * 1024 * 1024) { toast('Image must be under 3.5MB'); return; }
  const fr = new FileReader();
  fr.onload = () => cb(fr.result);
  fr.readAsDataURL(file);
}

function previewBox(label) {
  const img = el('img', { style: 'max-height:60px;max-width:160px;object-fit:contain;border-radius:8px;background:#f1efec;border:1px solid var(--line);padding:4px;display:none' });
  const none = el('span', { className: 'muted', textContent: label });
  const wrap = el('div', { style: 'display:flex;align-items:center;gap:10px;min-height:66px' }, img, none);
  wrap.set = (src) => { if (src) { img.src = src; img.style.display = 'block'; none.style.display = 'none'; } else { img.style.display = 'none'; none.style.display = 'inline'; } };
  return wrap;
}

async function loadAppearance() {
  const s = await api('/api/admin/settings');
  const ap = { ...s };
  const root = $('appearance');

  // Logo
  const logoPrev = previewBox('Placeholder “YOUR LOGO” shown');
  logoPrev.set(ap.logo);
  const logoFile = el('input', { type: 'file', accept: 'image/*' });
  logoFile.onchange = () => readImage(logoFile.files[0], (d) => { ap.logo = d; logoPrev.set(d); });
  const logoClear = el('button', { type: 'button', className: 'small', textContent: 'Remove logo' });
  logoClear.onclick = () => { ap.logo = ''; logoPrev.set(''); logoFile.value = ''; };

  // Background
  const bgPrev = previewBox('Bundled photo (default)');
  bgPrev.set(ap.background && ap.background !== 'none' ? ap.background : '');
  const bgState = el('span', { className: 'muted', style: 'font-size:.85rem' });
  const setBgState = () => { bgState.textContent = ap.background === 'none' ? 'No photo — solid colour' : (ap.background ? 'Custom image' : 'Bundled default photo'); };
  setBgState();
  const bgFile = el('input', { type: 'file', accept: 'image/*' });
  bgFile.onchange = () => readImage(bgFile.files[0], (d) => { ap.background = d; bgPrev.set(d); setBgState(); });
  const bgNone = el('button', { type: 'button', className: 'small', textContent: 'No photo (solid colour)' });
  bgNone.onclick = () => { ap.background = 'none'; bgPrev.set(''); bgFile.value = ''; setBgState(); };
  const bgDefault = el('button', { type: 'button', className: 'small', textContent: 'Restore default photo' });
  bgDefault.onclick = () => { ap.background = ''; bgPrev.set(''); bgFile.value = ''; setBgState(); };

  // Primary colour
  const color = el('input', { type: 'color', value: /^#[0-9a-fA-F]{6}$/.test(ap.primaryColor) ? ap.primaryColor : '#ED8B36', style: 'width:52px;height:38px;padding:2px;border-radius:10px' });
  const colorHex = el('input', { type: 'text', value: color.value, style: 'width:110px;font-family:ui-monospace,monospace' });
  color.oninput = () => { colorHex.value = color.value.toUpperCase(); ap.primaryColor = color.value.toUpperCase(); };
  colorHex.oninput = () => { if (/^#[0-9a-fA-F]{6}$/.test(colorHex.value)) { color.value = colorHex.value; ap.primaryColor = colorHex.value.toUpperCase(); } };

  // Overlay strength
  const veil = el('input', { type: 'range', min: '0', max: '0.9', step: '0.05', value: ap.veil || '0.5', style: 'width:220px;vertical-align:middle' });
  const veilNum = el('span', { className: 'muted', textContent: Number(ap.veil || 0.5).toFixed(2) });
  veil.oninput = () => { ap.veil = veil.value; veilNum.textContent = Number(veil.value).toFixed(2); };

  // Footer text
  const footer = el('input', { type: 'text', value: ap.footer || '', style: 'width:100%;max-width:520px' });
  footer.oninput = () => { ap.footer = footer.value; };

  // Thank-you announcement (shown after submitting)
  const sTitle = el('input', { type: 'text', value: ap.successTitle || '', style: 'width:100%;max-width:520px' });
  sTitle.oninput = () => { ap.successTitle = sTitle.value; };
  const sMsg = el('input', { type: 'text', value: ap.successMessage || '', style: 'width:100%;max-width:520px' });
  sMsg.oninput = () => { ap.successMessage = sMsg.value; };
  const sBtn = el('input', { type: 'text', value: ap.successButton || '', style: 'width:100%;max-width:260px' });
  sBtn.oninput = () => { ap.successButton = sBtn.value; };
  const labelled = (t, ctrl) => el('div', { style: 'flex:1;min-width:220px' }, el('label', { textContent: t, style: 'display:block;font-size:.78rem;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px' }), ctrl);

  const row = (title, hint, ...controls) => el('div', { className: 'fieldcard' },
    el('strong', { textContent: title }),
    hint ? el('p', { className: 'muted', style: 'margin:4px 0 10px;font-size:.85rem', textContent: hint }) : el('span'),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:12px;align-items:center' }, ...controls));

  const save = el('button', { type: 'button', className: 'primary', textContent: 'Save appearance' });
  save.onclick = async () => {
    save.disabled = true;
    try {
      await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({
        primaryColor: ap.primaryColor, logo: ap.logo, background: ap.background, veil: ap.veil, footer: ap.footer,
        successTitle: ap.successTitle, successMessage: ap.successMessage, successButton: ap.successButton,
      }) });
      toast('Appearance saved — the live form is updated');
    } catch (e) { toast(e.message); }
    finally { save.disabled = false; }
  };

  root.replaceChildren(
    row('Logo', 'Shown in the orange header. PNG or SVG with a transparent background works best.', logoPrev, logoFile, logoClear),
    row('Background photo', 'Appears inside the form card behind the fields.', bgPrev, bgState, bgFile, bgNone, bgDefault),
    row('Primary colour', 'Used for the header, buttons, icons and accents.', color, colorHex),
    row('Background overlay', 'How much the photo is softened so text stays readable (higher = lighter).', veil, veilNum),
    row('Footer text', 'The reassurance line under the Submit button.', footer),
    row('Thank-you announcement', 'Shown after a visitor submits the form.',
      labelled('Title', sTitle), labelled('Message', sMsg), labelled('Button', sBtn)),
    el('div', { style: 'margin-top:6px' }, save));
}

// ---------- Wiring ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    const r = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) });
    role = r.role;
    $('password').value = '';
    showDash();
  } catch (err) { $('login-error').textContent = err.message; }
});

$('logout').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }); role = null; showLogin(); };
$('refresh').onclick = () => loadSubmissions().then(() => toast('Refreshed'));
$('status-filter').onchange = () => loadSubmissions();
const addPageBtn = $('add-page');
if (addPageBtn) addPageBtn.onclick = async () => {
  try { await api('/api/admin/pages', { method: 'POST', body: JSON.stringify({ title: 'New Page', description: '' }) }); toast('Page added'); loadBuilder(); }
  catch (e) { toast(e.message); }
};

const TABS = ['subs', 'builder', 'appearance'];
document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    for (const t of TABS) { const el = $(`tab-${t}`); if (el) el.classList.toggle('hidden', b.dataset.tab !== t); }
    if (b.dataset.tab === 'appearance') loadAppearance().catch((e) => toast(e.message));
  };
});

fetch('/api/admin/me').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.ok) { role = j.role; showDash(); } else showLogin(); });
