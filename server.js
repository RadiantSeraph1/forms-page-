const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
// Super admin (full access) keeps ADMIN_PASSWORD; normal admins (submissions only) use STAFF_PASSWORD.
const SUPER_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const STAFF_PASSWORD = process.env.STAFF_PASSWORD || 'staff';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');

if (!process.env.ADMIN_PASSWORD) {
  console.warn('WARNING: ADMIN_PASSWORD (super admin) not set, using default "admin". Set it before deploying.');
}
if (!process.env.STAFF_PASSWORD) {
  console.warn('WARNING: STAFF_PASSWORD (normal admin) not set, using default "staff". Set it before deploying.');
}

// ---------- Database ----------
const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS pages (
    page INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page INTEGER NOT NULL,
    key TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    type TEXT NOT NULL,
    placeholder TEXT NOT NULL DEFAULT '',
    required INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    data TEXT NOT NULL
  );
`);

// Migrate older databases: add progress-tracking columns to submissions
{
  const cols = db.prepare('PRAGMA table_info(submissions)').all().map((c) => c.name);
  const add = (name, def) => { if (!cols.includes(name)) db.exec(`ALTER TABLE submissions ADD COLUMN ${name} ${def}`); };
  add('status', "TEXT NOT NULL DEFAULT 'completed'"); // 'in_progress' | 'completed'
  add('last_page', 'INTEGER NOT NULL DEFAULT 0');     // highest page saved
  add('updated_at', 'TEXT');
  add('token', 'TEXT');                                // secret that lets the browser update its own draft
}
// ... and an icon column on fields
{
  const cols = db.prepare('PRAGMA table_info(fields)').all().map((c) => c.name);
  if (!cols.includes('icon')) db.exec("ALTER TABLE fields ADD COLUMN icon TEXT NOT NULL DEFAULT ''");
}

// Branding / appearance settings (key-value)
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const DEFAULT_SETTINGS = {
  primaryColor: '#ED8B36',
  logo: '',                 // '' = built-in placeholder, else an image data URL
  background: '',           // '' = bundled photo, 'none' = solid colour, else an image data URL
  veil: '0.5',              // overlay strength over the background photo (0–0.9)
  footer: 'Your information is secure and will only be used for official company purposes.',
  successTitle: 'Thank you!',
  successMessage: 'Your submission has been received.',
  successButton: 'Submit another',
};
const putSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // ~4MB data URL
function isImageDataUrl(v) { return typeof v === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(v) && v.length <= MAX_IMAGE_BYTES; }

// Field types and icons the admin may choose from (keep in sync with public/icons.js)
const FIELD_TYPES = ['text', 'tel', 'date', 'email', 'number'];
const ICON_NAMES = ['text', 'user', 'id', 'hash', 'star', 'clock', 'calendar', 'phone', 'mail', 'lock', 'team', 'home', 'pin', 'globe'];
const DEFAULT_ICON = { text: 'text', tel: 'phone', date: 'calendar', email: 'mail', number: 'hash' };

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';
}
function uniqueKey(base) {
  let key = base;
  let n = 2;
  while (db.prepare('SELECT 1 FROM fields WHERE key = ?').get(key)) key = `${base}_${n++}`;
  return key;
}

// Seed default pages/fields on first run
if (db.prepare('SELECT COUNT(*) AS n FROM pages').get().n === 0) {
  const addPage = db.prepare('INSERT INTO pages (page, title, description) VALUES (?, ?, ?)');
  addPage.run(1, 'Your Details', 'Tell us a bit about yourself.');
  addPage.run(2, 'Usernames', 'Enter the three usernames.');
  addPage.run(3, 'Team', 'Enter your team code.');
  addPage.run(4, 'Review & Submit', 'Check your answers before submitting.');

  const addField = db.prepare(
    'INSERT INTO fields (page, key, label, type, placeholder, required, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  addField.run(1, 'name', 'Full Name', 'text', 'Jane Doe', 1, 1);
  addField.run(1, 'phone', 'Phone Number', 'tel', '+1 555 123 4567', 1, 2);
  addField.run(1, 'date', 'Date', 'date', '', 1, 3);
  addField.run(2, 'username1', 'Username 1', 'text', '', 1, 1);
  addField.run(2, 'username2', 'Username 2', 'text', '', 1, 2);
  addField.run(2, 'username3', 'Username 3', 'text', '', 1, 3);
  addField.run(3, 'team_code', 'Team Code', 'text', 'ABC123', 1, 1);
  // Set sensible default icons on the seeded fields
  const setIcon = db.prepare('UPDATE fields SET icon = ? WHERE key = ?');
  setIcon.run('user', 'name'); setIcon.run('phone', 'phone'); setIcon.run('calendar', 'date');
  setIcon.run('user', 'username1'); setIcon.run('user', 'username2'); setIcon.run('user', 'username3');
  setIcon.run('lock', 'team_code');
}

const getPages = () => db.prepare('SELECT * FROM pages ORDER BY page').all();
const getFields = () =>
  db.prepare('SELECT * FROM fields ORDER BY page, sort_order, id').all()
    .map((f) => ({ ...f, required: !!f.required }));

// ---------- App ----------
const app = express();
// Allow a larger body only on the settings route (image uploads as data URLs); everything else stays small.
const smallJson = express.json({ limit: '100kb' });
const bigJson = express.json({ limit: '6mb' });
app.use((req, res, next) => (req.path === '/api/admin/settings' && req.method === 'PUT' ? bigJson : smallJson)(req, res, next));
app.use(express.static(path.join(__dirname, 'public')));

// Public: form definition (+ branding)
app.get('/api/form', (req, res) => {
  res.json({ pages: getPages(), fields: getFields(), settings: getSettings() });
});

// Validate and clean the given fields from input. Returns { data, errors }.
function validate(fields, input) {
  const data = {};
  const errors = {};
  for (const f of fields) {
    const raw = input[f.key];
    const value = typeof raw === 'string' ? raw.trim().slice(0, 500) : '';
    if (f.required && !value) errors[f.key] = `${f.label} is required`;
    else if (value && f.type === 'tel' && !/^[0-9+()\-.\s]{5,25}$/.test(value)) errors[f.key] = `${f.label} is not a valid phone number`;
    else if (value && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors[f.key] = `${f.label} is not a valid date`;
    else if (value && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors[f.key] = `${f.label} is not a valid email address`;
    else if (value && f.type === 'number' && !/^-?\d+(\.\d+)?$/.test(value)) errors[f.key] = `${f.label} must be a number`;
    data[f.key] = value;
  }
  return { data, errors };
}

// Look up a draft the browser owns (id + matching secret token)
function findOwnDraft(id, token) {
  if (!Number.isInteger(id) || typeof token !== 'string') return null;
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id);
  if (!row || !row.token || row.token.length !== token.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(row.token), Buffer.from(token))) return null;
  return row;
}

// Public: save one page. Creates the draft on the first page, updates it after that.
app.post('/api/progress', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const page = Number(body.page);
  const fields = getFields();
  // Valid to save any real content page (a page that exists and isn't the review page)
  if (!db.prepare('SELECT 1 FROM pages WHERE page = ?').get(page) || page === reviewPageNum()) {
    return res.status(400).json({ error: 'Unknown page' });
  }

  // Validate every page up to and including this one, so a draft is always complete so far
  const { data, errors } = validate(fields.filter((f) => f.page <= page), body.values || {});
  if (Object.keys(errors).length) return res.status(400).json({ errors });

  if (body.id == null) {
    const token = crypto.randomBytes(24).toString('hex');
    const result = db.prepare(
      "INSERT INTO submissions (data, status, last_page, updated_at, token) VALUES (?, 'in_progress', ?, datetime('now'), ?)"
    ).run(JSON.stringify(data), page, token);
    return res.json({ ok: true, id: Number(result.lastInsertRowid), token });
  }

  const row = findOwnDraft(Number(body.id), body.token);
  if (!row) return res.status(403).json({ error: 'Draft not found' });
  if (row.status === 'completed') return res.status(409).json({ error: 'Already submitted' });
  const merged = { ...JSON.parse(row.data), ...data };
  db.prepare("UPDATE submissions SET data = ?, last_page = MAX(last_page, ?), updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify(merged), page, row.id);
  res.json({ ok: true, id: row.id, token: body.token });
});

// Public: final submit. Checks every field of the saved draft and marks it completed.
app.post('/api/submit', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const row = findOwnDraft(Number(body.id), body.token);
  if (!row) return res.status(403).json({ error: 'Draft not found' });
  if (row.status === 'completed') return res.json({ ok: true, id: row.id });
  const fields = getFields();
  const { data, errors } = validate(fields, JSON.parse(row.data));
  if (Object.keys(errors).length) return res.status(400).json({ errors });
  const lastPage = db.prepare('SELECT MAX(page) AS n FROM pages').get().n;
  db.prepare("UPDATE submissions SET data = ?, status = 'completed', last_page = ?, updated_at = datetime('now'), token = NULL WHERE id = ?")
    .run(JSON.stringify(data), lastPage, row.id);
  res.json({ ok: true, id: row.id });
});

// ---------- Admin auth (in-memory sessions, httpOnly cookie) ----------
const sessions = new Map(); // token -> { exp, role }
const SESSION_MS = 8 * 60 * 60 * 1000;

function getToken(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)admin_session=([a-f0-9]+)/);
  return m ? m[1] : null;
}

function currentSession(req) {
  const token = getToken(req);
  const s = token && sessions.get(token);
  if (!s || s.exp < Date.now()) { if (token) sessions.delete(token); return null; }
  return s;
}

function requireAdmin(req, res, next) {
  const s = currentSession(req);
  if (!s) return res.status(401).json({ error: 'Not logged in' });
  req.role = s.role;
  next();
}

function requireSuper(req, res, next) {
  const s = currentSession(req);
  if (!s) return res.status(401).json({ error: 'Not logged in' });
  if (s.role !== 'super') return res.status(403).json({ error: 'Super admin access required' });
  req.role = s.role;
  next();
}

function matches(given, password) {
  const g = Buffer.from(given);
  const e = Buffer.from(password);
  return g.length === e.length && crypto.timingSafeEqual(g, e);
}

app.post('/api/admin/login', (req, res) => {
  const given = String((req.body && req.body.password) || '');
  let role = null;
  if (matches(given, SUPER_PASSWORD)) role = 'super';
  else if (matches(given, STAFF_PASSWORD)) role = 'staff';
  if (!role) return res.status(401).json({ error: 'Wrong password' });
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { exp: Date.now() + SESSION_MS, role });
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `admin_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`);
  res.json({ ok: true, role });
});

app.post('/api/admin/logout', (req, res) => {
  sessions.delete(getToken(req));
  res.setHeader('Set-Cookie', 'admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true, role: req.role }));

// Admin: read / update branding
app.get('/api/admin/settings', requireSuper, (req, res) => res.json(getSettings()));

app.put('/api/admin/settings', requireSuper, (req, res) => {
  const b = req.body || {};
  if ('primaryColor' in b) {
    if (!/^#[0-9a-fA-F]{6}$/.test(b.primaryColor)) return res.status(400).json({ error: 'Colour must be a hex value like #ED8B36' });
    putSetting.run('primaryColor', b.primaryColor.toUpperCase());
  }
  if ('veil' in b) {
    const v = Number(b.veil);
    if (!(v >= 0 && v <= 0.9)) return res.status(400).json({ error: 'Overlay must be between 0 and 0.9' });
    putSetting.run('veil', String(v));
  }
  if ('footer' in b) putSetting.run('footer', String(b.footer ?? '').slice(0, 300));
  if ('successTitle' in b) putSetting.run('successTitle', String(b.successTitle ?? '').slice(0, 120));
  if ('successMessage' in b) putSetting.run('successMessage', String(b.successMessage ?? '').slice(0, 400));
  if ('successButton' in b) putSetting.run('successButton', String(b.successButton ?? '').slice(0, 60));
  if ('logo' in b) {
    if (b.logo !== '' && !isImageDataUrl(b.logo)) return res.status(400).json({ error: 'Logo must be an image under 4MB' });
    putSetting.run('logo', b.logo);
  }
  if ('background' in b) {
    if (b.background !== '' && b.background !== 'none' && !isImageDataUrl(b.background)) return res.status(400).json({ error: 'Background must be an image under 4MB' });
    putSetting.run('background', b.background);
  }
  res.json({ ok: true });
});

// Admin: submissions
app.get('/api/admin/submissions', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM submissions ORDER BY id DESC').all()
    .map((r) => ({
      id: r.id, created_at: r.created_at, updated_at: r.updated_at || r.created_at,
      status: r.status, last_page: r.last_page, data: JSON.parse(r.data),
    }));
  res.json({ pages: getPages(), fields: getFields(), submissions: rows });
});

app.delete('/api/admin/submissions/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM submissions WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/submissions.csv', requireAdmin, (req, res) => {
  const fields = getFields();
  const rows = db.prepare('SELECT * FROM submissions ORDER BY id').all();
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // guard against spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [['ID', 'Status', 'Last Page Saved', 'Started At', 'Last Updated', ...fields.map((f) => f.label)].map(esc).join(',')];
  for (const r of rows) {
    const d = JSON.parse(r.data);
    const status = r.status === 'completed' ? 'Completed' : 'In progress';
    lines.push([r.id, status, r.last_page, r.created_at, r.updated_at || r.created_at, ...fields.map((f) => d[f.key])].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="submissions.csv"');
  res.send(lines.join('\n'));
});

// The review/submit page is always the last page and holds no fields.
const reviewPageNum = () => db.prepare('SELECT MAX(page) AS n FROM pages').get().n;

// Admin: add a field
app.post('/api/admin/fields', requireSuper, (req, res) => {
  const { page, label, type, placeholder, required, icon } = req.body || {};
  const pageNum = Number(page);
  if (!db.prepare('SELECT 1 FROM pages WHERE page = ?').get(pageNum)) return res.status(400).json({ error: 'Unknown page' });
  if (pageNum === reviewPageNum()) return res.status(400).json({ error: 'Cannot add fields to the review page' });
  if (typeof label !== 'string' || !label.trim()) return res.status(400).json({ error: 'Label is required' });
  const ftype = FIELD_TYPES.includes(type) ? type : 'text';
  const ficon = ICON_NAMES.includes(icon) ? icon : (DEFAULT_ICON[ftype] || 'text');
  const key = uniqueKey(slugify(label));
  const nextOrder = (db.prepare('SELECT MAX(sort_order) AS n FROM fields WHERE page = ?').get(pageNum).n || 0) + 1;
  const result = db.prepare(
    'INSERT INTO fields (page, key, label, type, placeholder, required, sort_order, icon) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(pageNum, key, label.trim().slice(0, 200), ftype, String(placeholder ?? '').slice(0, 200), required === false ? 0 : 1, nextOrder, ficon);
  res.json({ ok: true, id: Number(result.lastInsertRowid), key });
});

// Admin: edit a field (label, placeholder, required, type, icon, page, order)
app.put('/api/admin/fields/:id', requireSuper, (req, res) => {
  const { label, placeholder, required, type, icon, page, sort_order } = req.body || {};
  if (typeof label !== 'string' || !label.trim()) return res.status(400).json({ error: 'Label is required' });
  const existing = db.prepare('SELECT * FROM fields WHERE id = ?').get(Number(req.params.id));
  if (!existing) return res.status(404).json({ error: 'Field not found' });
  const ftype = FIELD_TYPES.includes(type) ? type : existing.type;
  const ficon = ICON_NAMES.includes(icon) ? icon : existing.icon;
  let pageNum = page == null ? existing.page : Number(page);
  if (!db.prepare('SELECT 1 FROM pages WHERE page = ?').get(pageNum) || pageNum === reviewPageNum()) pageNum = existing.page;
  db.prepare('UPDATE fields SET label = ?, placeholder = ?, required = ?, type = ?, icon = ?, page = ?, sort_order = ? WHERE id = ?').run(
    label.trim().slice(0, 200),
    String(placeholder ?? '').slice(0, 200),
    required ? 1 : 0,
    ftype,
    ficon,
    pageNum,
    sort_order == null ? existing.sort_order : Number(sort_order),
    existing.id
  );
  res.json({ ok: true });
});

// Admin: delete a field
app.delete('/api/admin/fields/:id', requireSuper, (req, res) => {
  const result = db.prepare('DELETE FROM fields WHERE id = ?').run(Number(req.params.id));
  if (result.changes === 0) return res.status(404).json({ error: 'Field not found' });
  res.json({ ok: true });
});

// Admin: edit page titles / descriptions
app.put('/api/admin/pages/:page', requireSuper, (req, res) => {
  const { title, description } = req.body || {};
  if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'Title is required' });
  const result = db.prepare('UPDATE pages SET title = ?, description = ? WHERE page = ?').run(
    title.trim().slice(0, 200),
    String(description ?? '').slice(0, 500),
    Number(req.params.page)
  );
  if (result.changes === 0) return res.status(404).json({ error: 'Page not found' });
  res.json({ ok: true });
});

// Admin: add a content page (inserted just before the review page)
app.post('/api/admin/pages', requireSuper, (req, res) => {
  const { title, description } = req.body || {};
  const review = reviewPageNum();
  const tx = db.prepare('UPDATE pages SET page = page + 1 WHERE page >= ?');
  db.exec('BEGIN');
  try {
    tx.run(review); // push the review page up one
    db.prepare('INSERT INTO pages (page, title, description) VALUES (?, ?, ?)').run(
      review,
      (typeof title === 'string' && title.trim() ? title.trim() : 'New Page').slice(0, 200),
      String(description ?? '').slice(0, 500)
    );
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Could not add page' }); }
  res.json({ ok: true, page: review });
});

// Admin: delete a content page (and its fields); renumbers the rest, keeps review last
app.delete('/api/admin/pages/:page', requireSuper, (req, res) => {
  const p = Number(req.params.page);
  const review = reviewPageNum();
  if (p === review) return res.status(400).json({ error: 'Cannot delete the review page' });
  if (!db.prepare('SELECT 1 FROM pages WHERE page = ?').get(p)) return res.status(404).json({ error: 'Page not found' });
  if (review <= 2) return res.status(400).json({ error: 'The form must keep at least one page before the review page' });
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM fields WHERE page = ?').run(p);
    db.prepare('DELETE FROM pages WHERE page = ?').run(p);
    db.prepare('UPDATE fields SET page = page - 1 WHERE page > ?').run(p);
    db.prepare('UPDATE pages SET page = page - 1 WHERE page > ?').run(p);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Could not delete page' }); }
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Form:  http://localhost:${PORT}/`);
  console.log(`Admin: http://localhost:${PORT}/admin.html`);
});
