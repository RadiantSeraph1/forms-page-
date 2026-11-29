const $ = (id) => document.getElementById(id);
const state = { pages: [], fields: [], current: 0, values: {} };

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
    input.addEventListener('input', () => { state.values[f.key] = input.value; });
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

async function submit() {
  $('next').disabled = true;
  try {
    const res = await fetch('/api/submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.values),
    });
    const json = await res.json();
    if (!res.ok) {
      $('form-error').textContent = Object.values(json.errors || { e: 'Submission failed' }).join('. ');
      return;
    }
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

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (isReviewPage()) return submit();
  if (!validatePage()) return;
  state.current++;
  render();
});

$('back').addEventListener('click', () => { if (state.current > 0) { state.current--; render(); } });

fetch('/api/form').then((r) => r.json()).then(({ pages, fields }) => {
  state.pages = pages;
  state.fields = fields;
  render();
}).catch(() => { $('title').textContent = 'Could not load form'; });
