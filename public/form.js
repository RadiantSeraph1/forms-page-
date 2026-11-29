const $ = (id) => document.getElementById(id);

// Draft id/token are kept in sessionStorage so a page refresh resumes the same draft
const saved = JSON.parse(sessionStorage.getItem('formDraft') || 'null') || {};
const state = {
  pages: [], fields: [], current: saved.current || 0, values: saved.values || {},
  id: saved.id ?? null, token: saved.token ?? null,
};
const persist = () => sessionStorage.setItem('formDraft', JSON.stringify({ id: state.id, token: state.token, current: state.current, values: state.values }));
const clearDraft = () => sessionStorage.removeItem('formDraft');

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const fieldsFor = (pageNum) => state.fields.filter((f) => f.page === pageNum);
const isReviewPage = () => state.current === state.pages.length - 1;
const contentPages = () => state.pages.slice(0, -1);

// Chrome icons
$('badge').append(window.icon('edit'));
$('secure-icon').append(window.icon('lock'));
$('t-home').append(window.icon('home'));
$('t-doc').append(window.icon('doc'));
$('t-sun').append(window.icon('sun'));
$('t-bell').append(window.icon('bell'));

// Show a logo if one exists, otherwise keep the placeholder
const logo = $('logo');
logo.addEventListener('load', () => { logo.style.display = 'block'; $('logo-ph').style.display = 'none'; });
logo.addEventListener('error', () => { logo.style.display = 'none'; $('logo-ph').style.display = 'block'; });

// Darken/lighten a #rrggbb colour by a ratio toward black (neg) or white (pos)
function shade(hex, ratio) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const t = ratio < 0 ? 0 : 255, p = Math.abs(ratio);
  r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
  return '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Apply admin branding to the form
function applySettings(s = {}) {
  const root = document.documentElement.style;
  if (/^#[0-9a-fA-F]{6}$/.test(s.primaryColor || '')) {
    root.setProperty('--orange', s.primaryColor);
    root.setProperty('--orange-dark', shade(s.primaryColor, -0.16));
    root.setProperty('--orange-soft', shade(s.primaryColor, 0.78));
  }
  if (s.veil != null && s.veil !== '') root.setProperty('--veil', String(s.veil));

  const shell = document.querySelector('.shell');
  if (s.background === 'none') {
    shell.classList.add('no-photo');
  } else {
    shell.classList.remove('no-photo');
    shell.style.backgroundImage = `url("${s.background ? s.background : 'background.png'}")`;
  }

  if (s.logo) logo.src = s.logo; else logo.src = 'logo.png';

  if (s.footer != null) $('secure-text').textContent = s.footer;
  if (s.successTitle) $('success-title').textContent = s.successTitle;
  if (s.successMessage) $('success-message').textContent = s.successMessage;
  if (s.successButton) $('success-button').textContent = s.successButton;
}

function render() {
  const page = state.pages[state.current];
  $('progress').replaceChildren(...state.pages.map((_, i) => el('span', { className: i <= state.current ? 'done' : '' })));
  $('step').textContent = `Step ${state.current + 1} of ${state.pages.length}`;
  $('title').textContent = page.title;
  $('description').textContent = page.description;
  $('back').style.visibility = state.current === 0 ? 'hidden' : 'visible';
  $('next').textContent = isReviewPage() ? 'Submit' : 'Next';
  $('form-error').textContent = '';

  const body = $('body');
  body.replaceChildren();

  if (isReviewPage()) {
    for (const p of contentPages()) {
      const fields = fieldsFor(p.page);
      if (!fields.length) continue;
      body.append(el('div', { className: 'review-section', textContent: p.title }));
      const dl = el('dl', { className: 'review' });
      for (const f of fields) {
        dl.append(el('div', {}, el('dt', { textContent: f.label }), el('dd', { textContent: state.values[f.key] || '—' })));
      }
      body.append(dl);
    }
    return;
  }

  for (const f of fieldsFor(page.page)) {
    const id = `f_${f.key}`;
    const label = el('label', { htmlFor: id, textContent: f.label });
    if (f.required) label.append(' ', el('span', { className: 'req', textContent: '*' }));
    const input = el('input', {
      id, name: f.key, type: f.type, placeholder: f.placeholder,
      value: state.values[f.key] || '', required: f.required,
    });
    if (f.type === 'tel') input.autocomplete = 'tel';
    if (f.type === 'email') input.autocomplete = 'email';
    if (f.key === 'name') input.autocomplete = 'name';
    input.addEventListener('input', () => { state.values[f.key] = input.value; persist(); });
    const wrap = el('div', { className: 'inp' }, window.icon(f.icon || 'text'), input);
    body.append(label, wrap, el('div', { className: 'error', id: `err_${f.key}` }));
  }
  body.querySelector('input')?.focus();
}

function validatePage() {
  let ok = true;
  for (const f of fieldsFor(state.pages[state.current].page)) {
    const v = (state.values[f.key] || '').trim();
    let msg = '';
    if (f.required && !v) msg = `${f.label} is required`;
    else if (v && f.type === 'tel' && !/^[0-9+()\-.\s]{5,25}$/.test(v)) msg = 'Please enter a valid phone number';
    else if (v && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) msg = 'Please enter a valid email address';
    else if (v && f.type === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) msg = 'Please enter a number';
    const e = $(`err_${f.key}`);
    if (e) e.textContent = msg;
    if (msg) ok = false;
  }
  return ok;
}

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

function showServerErrors(json, fallback) {
  const errs = json.errors || {};
  for (const [key, msg] of Object.entries(errs)) { const e = $(`err_${key}`); if (e) e.textContent = msg; }
  $('form-error').textContent = Object.keys(errs).length ? Object.values(errs).join('. ') : (json.error || fallback);
}

// Save the current page to the server before moving on
async function savePage() {
  const page = state.pages[state.current];
  // Send all answers so far (this page and earlier ones)
  const values = Object.fromEntries(state.fields.filter((f) => f.page <= page.page).map((f) => [f.key, state.values[f.key] || '']));
  $('next').disabled = true;
  $('next').textContent = 'Saving…';
  try {
    const { res, json } = await post('/api/progress', { id: state.id, token: state.token, page: page.page, values });
    if (res.status === 403 || res.status === 409) {
      clearDraft(); state.id = null; state.token = null;
      return savePage();
    }
    if (!res.ok) { showServerErrors(json, 'Could not save, please try again.'); return false; }
    state.id = json.id;
    state.token = json.token;
    return true;
  } catch {
    $('form-error').textContent = 'Network error, your answers were not saved. Please try again.';
    return false;
  } finally {
    $('next').disabled = false;
    $('next').textContent = isReviewPage() ? 'Submit' : 'Next';
  }
}

async function submit() {
  $('next').disabled = true;
  try {
    const { res, json } = await post('/api/submit', { id: state.id, token: state.token });
    if (!res.ok) { showServerErrors(json, 'Submission failed'); return; }
    clearDraft();
    $('form-wrap').classList.add('hidden');
    $('done').classList.remove('hidden');
  } catch {
    $('form-error').textContent = 'Network error — please try again.';
  } finally {
    $('next').disabled = false;
  }
}

// Move forward/back, skipping empty content pages (the review page is never skipped)
function goForward() {
  let next = state.current + 1;
  while (next < state.pages.length - 1 && fieldsFor(state.pages[next].page).length === 0) next++;
  state.current = next;
}
function goBack() {
  let prev = state.current - 1;
  while (prev > 0 && fieldsFor(state.pages[prev].page).length === 0) prev--;
  state.current = Math.max(0, prev);
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('next').disabled) return;
  if (isReviewPage()) return submit();
  if (!validatePage()) return;
  if (fieldsFor(state.pages[state.current].page).length && !(await savePage())) return;
  goForward();
  persist();
  render();
});

$('back').addEventListener('click', () => { if (state.current > 0) { goBack(); persist(); render(); } });

fetch('/api/form').then((r) => r.json()).then(({ pages, fields, settings }) => {
  state.pages = pages;
  state.fields = fields;
  applySettings(settings || {});
  // Can't resume on the review page (or out of range) without a saved draft
  if (state.current >= pages.length || (state.current > 0 && state.id == null)) state.current = 0;
  render();
}).catch(() => { $('title').textContent = 'Could not load form'; });
