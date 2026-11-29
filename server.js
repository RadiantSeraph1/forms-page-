const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');

if (!process.env.ADMIN_PASSWORD) {
  console.warn('WARNING: ADMIN_PASSWORD not set, using default "admin". Set it before deploying.');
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
}

const getPages = () => db.prepare('SELECT * FROM pages ORDER BY page').all();
const getFields = () =>
  db.prepare('SELECT * FROM fields ORDER BY page, sort_order, id').all()
    .map((f) => ({ ...f, required: !!f.required }));

// ---------- App ----------
const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Public: form definition
app.get('/api/form', (req, res) => {
  res.json({ pages: getPages(), fields: getFields() });
});

// Public: submit form
app.post('/api/submit', (req, res) => {
  const input = req.body && typeof req.body === 'object' ? req.body : {};
  const fields = getFields();
  const data = {};
  const errors = {};
  for (const f of fields) {
    const raw = input[f.key];
    const value = typeof raw === 'string' ? raw.trim().slice(0, 500) : '';
    if (f.required && !value) errors[f.key] = `${f.label} is required`;
    else if (value && f.type === 'tel' && !/^[0-9+()\-.\s]{5,25}$/.test(value)) errors[f.key] = `${f.label} is not a valid phone number`;
    else if (value && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors[f.key] = `${f.label} is not a valid date`;
    data[f.key] = value;
  }
  if (Object.keys(errors).length) return res.status(400).json({ errors });
  const result = db.prepare('INSERT INTO submissions (data) VALUES (?)').run(JSON.stringify(data));
  res.json({ ok: true, id: Number(result.lastInsertRowid) });
});

// ---------- Admin auth (in-memory sessions, httpOnly cookie) ----------
const sessions = new Map(); // token -> expiry
const SESSION_MS = 8 * 60 * 60 * 1000;

function getToken(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)admin_session=([a-f0-9]+)/);
  return m ? m[1] : null;
}

function requireAdmin(req, res, next) {
  const token = getToken(req);
  const exp = token && sessions.get(token);
  if (!exp || exp < Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ error: 'Not logged in' });
  }
  next();
}

app.post('/api/admin/login', (req, res) => {
  const given = Buffer.from(String((req.body && req.body.password) || ''));
  const expected = Buffer.from(ADMIN_PASSWORD);
  const ok = given.length === expected.length && crypto.timingSafeEqual(given, expected);
  if (!ok) return res.status(401).json({ error: 'Wrong password' });
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_MS);
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `admin_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`);
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  sessions.delete(getToken(req));
  res.setHeader('Set-Cookie', 'admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true }));

// Admin: submissions
app.get('/api/admin/submissions', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM submissions ORDER BY id DESC').all()
    .map((r) => ({ id: r.id, created_at: r.created_at, data: JSON.parse(r.data) }));
  res.json({ fields: getFields(), submissions: rows });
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
  const lines = [['ID', 'Submitted At', ...fields.map((f) => f.label)].map(esc).join(',')];
  for (const r of rows) {
    const d = JSON.parse(r.data);
    lines.push([r.id, r.created_at, ...fields.map((f) => d[f.key])].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="submissions.csv"');
  res.send(lines.join('\n'));
});

// Admin: edit field labels / placeholders / required
app.put('/api/admin/fields/:id', requireAdmin, (req, res) => {
  const { label, placeholder, required } = req.body || {};
  if (typeof label !== 'string' || !label.trim()) return res.status(400).json({ error: 'Label is required' });
  const result = db.prepare('UPDATE fields SET label = ?, placeholder = ?, required = ? WHERE id = ?').run(
    label.trim().slice(0, 200),
    String(placeholder ?? '').slice(0, 200),
    required ? 1 : 0,
    Number(req.params.id)
  );
  if (result.changes === 0) return res.status(404).json({ error: 'Field not found' });
  res.json({ ok: true });
});

// Admin: edit page titles / descriptions
app.put('/api/admin/pages/:page', requireAdmin, (req, res) => {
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

app.listen(PORT, () => {
  console.log(`Form:  http://localhost:${PORT}/`);
  console.log(`Admin: http://localhost:${PORT}/admin.html`);
});
