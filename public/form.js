const $ = (id) => document.getElementById(id);
// Draft id/token are kept in sessionStorage so a page refresh resumes the same draft
const saved = JSON.parse(sessionStorage.getItem('formDraft') || 'null') || {};
const state = { pages: [], fields: [], current: saved.current || 0, values: saved.values || {}, id: saved.id ?? null, token: saved.token ?? null };
const persist = () => sessionStorage.setItem('formDraft', JSON.stringify({ id: state.id, token: state.token, current: state.current, values: state.values }));
const clearDraft = () => sessionStorage.removeItem('formDraft');

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const fieldsFor = (pageNum) => state.fields.filter((f) => f.page === pageNum);
const isReviewPage = () => state.current === state.pages.length - 1;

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
    for (const p of state.pages.slice(0, -1)) {
      body.append(el('div', { className: 'review-section', textContent: p.title }));
      const dl = el('dl', { className: 'review' });
      for (const f of fieldsFor(p.page)) {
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
    if (f.key === 'name') input.autocomplete = 'name';
    input.addEventListener('input', () => { state.values[f.key] = input.value; persist(); });
    body.append(label, input, el('div', { className: 'error', id: `err_${f.key}` }));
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
    $(`err_${f.key}`).textContent = msg;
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
      // Draft is gone or already submitted: start a fresh one from this page's data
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
    if (!res.ok) {
      showServerErrors(json, 'Submission failed');
      return;
    }
    clearDraft();
    $('form').classList.add('hidden');
    $('progress').classList.add('hidden');
    $('step').classList.add('hidden');
    $('title').classList.add('hidden');
    $('description').classList.add('hidden');
    $('done').classList.remove('hidden');
  } catch {
    $('form-error').textContent = 'Network error — please try again.';
  } finally {
    $('next').disabled = false;
  }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('next').disabled) return;
  if (isReviewPage()) return submit();
  if (!validatePage()) return;
  if (!(await savePage())) return;
  state.current++;
  persist();
  render();
});

$('back').addEventListener('click', () => { if (state.current > 0) { state.current--; persist(); render(); } });

fetch('/api/form').then((r) => r.json()).then(({ pages, fields }) => {
  state.pages = pages;
  state.fields = fields;
  // Can't resume on the review page without a saved draft
  if (state.current >= pages.length || (state.current > 0 && state.id == null)) state.current = 0;
  render();
}).catch(() => { $('title').textContent = 'Could not load form'; });
