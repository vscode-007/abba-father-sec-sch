# AFASSS — Abba Father Arts and Science Secondary School

Official school website **and** result management portal.

> **School:** ABBA FATHER ARTS AND SCIENCE SECONDARY SCHOOL
> **Address:** Mpama Egbu, Owerri, Imo State
> **Phone:** +2348036707649 · **Email:** afasss@gmail.com

---

## Running the portal

```bash
npm install
npm start          # http://localhost:3000
```

Requirements: **Node.js 22.5+** (the portal uses the built-in `node:sqlite` driver, so
there is no native build step). No environment configuration is required.

Useful scripts:

| Command | Purpose |
| --- | --- |
| `npm start` | Start the portal on port 3000 (`PORT`/`HOST` env vars override) |
| `npm run dev` | Start with `--watch` for development |
| `npm run seed` | **Reset** the database to the initial deployment state |

The SQLite database lives in `data/afasss.db` (ignored by Git). It is created and seeded
automatically on first boot.

---

## Initial deployment state (created automatically)

| Setting | Initial value |
| --- | --- |
| School | ABBA FATHER ARTS AND SCIENCE SECONDARY SCHOOL |
| Academic Session | **2026/2027** (Current / Active) |
| Current Term | **First Term** |
| Term Status | **Awaiting Result Upload** |
| Result Publication | **Not Published** |

The 2026/2027 First Term opens with the upload window live (`Result Upload: Open`,
`Principal Review: Pending`, `Student Visibility: Not Published`). A closed `2025/2026`
session is also seeded with published results, PINs and Principal remarks so that
historical results, the official result template and the PIN gate can be demonstrated
immediately.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| SuperAdmin | `superadmin@afasss.ng` | `Admin@2026` |
| Principal | `principal@afasss.ng` | `Principal@2026` |
| Teacher | `teacher@afasss.ng` | `Teacher@2026` |
| Student | `adaeze.okonkwo@student.afasss.ng` | `Student@2026` |

Students: `ifeanyi.nwosu@student.afasss.ng` and `chiamaka.obi@student.afasss.ng`
(`Student@2026`). Each student's result PINs are listed on **My Results → Result PINs**
after sign-in. A public sample of the official result sheet is available at
`/result/sample` (HTML) and `/result/sample.pdf`.

Seeded result PINs (2025/2026, the published session):

| Student | First Term | Second Term | Third Term |
| --- | --- | --- | --- |
| Adaeze Okonkwo | `4801-9377` | `4802-9378` | `4803-9379` |
| Ifeanyi Nwosu | `4832-9394` | `4833-9395` | `4834-9396` |
| Chiamaka Obi | `4863-9411` | `4864-9412` | `4865-9413` |

`2026-0001` is issued to Adaeze for 2026/2027 First Term (still unpublished).

## Brand assets

All official imagery lives in **`public/assets/`** and is used exactly as supplied —
nothing is redrawn or re-created:

| File | Used as |
| --- | --- |
| `public/assets/Sec-Sch-logo.jpg` | School logo — public header, footer, portal sidebar, login page, favicon, **both corners of the official result sheet** and the **watermark** repeated across every page and across the result sheet (HTML print + PDF) |
| `public/assets/hero-img1.jpg` | Home hero (left panel) + assembly photo strip + admissions page hero |
| `public/assets/hero-img2.jpg` | Home hero (centre panel) + students-on-parade strip + about/news page hero + login page backdrop |
| `public/assets/hero-img3.jpg` | Home hero (right panel) + classroom strip + academics/contact page hero |

Paths used in code: `/assets/Sec-Sch-logo.jpg`, `/assets/hero-img1.jpg`,
`/assets/hero-img2.jpg`, `/assets/hero-img3.jpg` (served from `public/`), and
`public/assets/Sec-Sch-logo.jpg` for the PDF renderer.

---

## Feature map

### Public website
`/` home · `/about` · `/academics` · `/admissions` (online application) · `/news` ·
`/contact` (enquiry form) · `/login` (portal sign-in)

### Result portal — role by role

**Student** (`/student`)
* Dashboard, published-results list, **Result History** grouped by academic session
  (historical results from closed sessions stay accessible), result PINs, profile.
* **PIN gate:** a term's sheet opens only when the result is published **and** a valid
  PIN is supplied. The unlocked term is remembered in the session.
* The official sheet page offers **Print** (browser) and **Download PDF**.

**Teacher** (`/teacher`)
* Dashboard with upload-window status and entry progress.
* **Result entry** (`/teacher/results`): the current session/term is preselected;
  a closed or archived term cannot accept entries (server-side rejection *and*
  disabled inputs). 1st CA / 2nd CA / 3rd CA / Exam are validated against the
  configured maxima; total, grade and remark are computed automatically.
* **Submit to Principal** moves the term to *Awaiting Principal Review*.
* Read-only result previews and PDFs for the teacher's own classes only.

**Principal** (`/principal`)
* **Academic Session Management** (`/manage/sessions`): create sessions
  (2026/2027, 2027/2028 …), auto-create First/Second/Third Term, edit dates, open a
  session, set the current term, open/close term upload windows, close/reopen terms,
  close and archive sessions. Only one current session and one current term exist at
  any time. Closing warns about outstanding submissions, pending reviews and
  unpublished approved results, and **never deletes** records.
* **Result review & approval** (`/principal/results`) — approve or return results.
* **Principal's remarks** (`/principal/remark`) — one saved remark per student per
  term; class positions and averages are recomputed automatically.
* **Publication control** (`/manage/publication`) — approve, publish, unpublish per term;
  publication is blocked while results await review or while a student has no remark.
* **Result PINs** (`/manage/pins`) — issue, reissue, revoke.
* Students, classes, subjects, teacher assignments.

**SuperAdmin** (`/admin`) — user accounts, activity log, enquiries and applications.

---

## Official result sheet

A single reusable template — `views/partials/result-sheet.ejs` — renders the official
**A4 portrait** report for every student, class, term and session:

1. **School header** — official crest (top-left, repeated top-right), school name, address
   (*Mpama Egbu, Owerri, Imo State.*), phone (+2348036707649), email (afasss@gmail.com).
2. **Student information** — name, registration number, class, term, session
   (read automatically from the student record and the selected result).
3. **Academic result table** — `# · Subject · 1st CA · 2nd CA · 3rd CA · Exam · Total ·
   Grade · Remark` with automatic totals and grades.
4. **Result summary** — total marks, overall average, subjects offered, class position,
   class average, Principal's general remark, date of publication, grading legend
   (A1 Excellent → F9 Fail) and signature areas (student, form master,
   Principal's signature, school stamp).

The sheet carries the school crest as a watermark behind the content, and every page of
the site (public pages, portal pages, login) is watermarked with the same crest.

Printing uses `@page { size: A4 portrait }` and hides the sidebar, navigation, buttons and
toolbars; the PDF export (`src/routes/pdf.js`) draws the same sheet with PDFKit so the
online, printed and downloaded versions are visually identical.

Only results that have been **approved by the Principal**, **given a saved remark**,
**published for the term** and **unlocked with a valid result PIN** can be displayed.

---

## Tech notes

* Express + EJS server-rendered pages, hand-written CSS (`public/css/app.css`).
* `node:sqlite` storage, scrypt password hashing, cookie sessions stored in SQLite.
* Every privileged action is written to an audit log visible to the SuperAdmin.
