# Forms Page

A 4-step web form with an admin dashboard, backed by Node.js + Express + SQLite.

**Form steps**
1. Name, phone number, date
2. Three usernames
3. Team code
4. Review & submit

Each page is saved to the server when the user clicks **Next**, so partial entries show up in the admin dashboard straight away (marked *In progress: page X of 4*). A page refresh resumes the same entry.

**Admin dashboards**

*Normal admin* (`/admin.html`) — password `STAFF_PASSWORD`:
- View, filter (completed / in progress), delete and export (CSV) all submissions; the table auto-refreshes every 5 seconds
- **Form Builder:** add, rename, retype (text/phone/date/email/number), re-icon, reorder-by-page and delete fields; add and delete pages; edit page titles/descriptions — all changes appear on the form immediately
- View, filter (completed / in progress), delete and export (CSV) submissions; the table auto-refreshes every 5 seconds

*Super admin* (`/super.html`) — password `ADMIN_PASSWORD`: everything the normal admin can do, plus
- **Form Builder:** add, rename, retype (text/phone/date/email/number), re-icon, reorder-by-page and delete fields; add and delete pages; edit page titles/descriptions
- **Appearance:** set the logo, background photo (or a solid colour), primary colour, overlay strength, footer text and the thank-you announcement (title, message, button) shown after submitting

## Run

Requires Node.js 22.5+ (uses the built-in `node:sqlite`).

```bash
npm install
ADMIN_PASSWORD='choose-a-strong-password' npm start
```

- Form: http://localhost:3000/
- Admin: http://localhost:3000/admin.html

Environment variables: `PORT` (default 3000), `ADMIN_PASSWORD` (super admin, default `admin` — change it), `STAFF_PASSWORD` (normal admin, default `staff` — change it), `DB_PATH` (default `./data.db`).

Data is stored in a SQLite file. Each submission is stored by field *key* (e.g. `username1`), so renaming a label never breaks old submissions.

## Logo

Drop your logo at `public/logo.png` (or `.svg` and update the `<img>` in `public/index.html`). Until then the orange header shows a "YOUR LOGO" placeholder.
