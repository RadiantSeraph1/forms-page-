# Forms Page

A 4-step web form with an admin dashboard, backed by Node.js + Express + SQLite.

**Form steps**
1. Name, phone number, date
2. Three usernames
3. Team code
4. Review & submit

**Admin dashboard** (`/admin.html`)
- View, delete and export (CSV) all submissions
- Rename field labels, placeholders and required flags, and page titles/descriptions — changes show on the form immediately

## Run

Requires Node.js 22.5+ (uses the built-in `node:sqlite`).

```bash
npm install
ADMIN_PASSWORD='choose-a-strong-password' npm start
```

- Form: http://localhost:3000/
- Admin: http://localhost:3000/admin.html

Environment variables: `PORT` (default 3000), `ADMIN_PASSWORD` (default `admin` — change it), `DB_PATH` (default `./data.db`).

Data is stored in a SQLite file. Each submission is stored by field *key* (e.g. `username1`), so renaming a label never breaks old submissions.
