'use strict';
/**
 * AFASSS Result Portal — database layer.
 * Uses Node's built-in SQLite driver (node:sqlite) so the portal has no native
 * build dependencies. The schema and the initial deployment state are created
 * automatically on first boot.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.AFASSS_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = process.env.AFASSS_DB || path.join(DATA_DIR, 'afasss.db');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/* ------------------------------------------------------------------ */
/* small query helpers                                                */
/* ------------------------------------------------------------------ */
function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}
function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}
function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* schema                                                              */
/* ------------------------------------------------------------------ */
function migrate() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('superadmin','principal','teacher','student')),
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions_tbl (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    level TEXT NOT NULL,
    section TEXT NOT NULL,
    form_master TEXT
  );

  CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL DEFAULT 'General'
  );

  CREATE TABLE IF NOT EXISTS class_subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    UNIQUE (class_id, subject_id)
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reg_no TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    class_id INTEGER NOT NULL REFERENCES classes(id),
    gender TEXT,
    date_of_birth TEXT,
    guardian_name TEXT,
    guardian_phone TEXT,
    address TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS teacher_assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    UNIQUE (teacher_id, class_id, subject_id)
  );

  CREATE TABLE IF NOT EXISTS academic_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','current','closed')),
    archived INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_by INTEGER REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    start_date TEXT,
    end_date TEXT,
    status TEXT NOT NULL DEFAULT 'upcoming'
      CHECK (status IN ('upcoming','active','closed')),
    result_status TEXT NOT NULL DEFAULT 'awaiting_upload'
      CHECK (result_status IN ('awaiting_upload','in_progress','awaiting_review','approved','published')),
    results_open INTEGER NOT NULL DEFAULT 0,
    is_current INTEGER NOT NULL DEFAULT 0,
    published_at TEXT,
    published_by INTEGER REFERENCES users(id),
    closed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (session_id, name)
  );

  CREATE TABLE IF NOT EXISTS results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    class_id INTEGER NOT NULL REFERENCES classes(id),
    subject_id INTEGER NOT NULL REFERENCES subjects(id),
    session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
    term_id INTEGER NOT NULL REFERENCES terms(id),
    ca1 REAL NOT NULL DEFAULT 0,
    ca2 REAL NOT NULL DEFAULT 0,
    ca3 REAL NOT NULL DEFAULT 0,
    exam REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    grade TEXT,
    grade_remark TEXT,
    status TEXT NOT NULL DEFAULT 'submitted'
      CHECK (status IN ('submitted','approved','published','rejected')),
    entered_by INTEGER REFERENCES users(id),
    submitted_at TEXT,
    approved_by INTEGER REFERENCES users(id),
    approved_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (student_id, subject_id, term_id)
  );

  CREATE TABLE IF NOT EXISTS term_summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
    principal_remark TEXT,
    class_position INTEGER,
    class_average REAL,
    total_marks REAL,
    average REAL,
    subjects_offered INTEGER,
    published_at TEXT,
    published_by INTEGER REFERENCES users(id),
    UNIQUE (student_id, term_id)
  );

  CREATE TABLE IF NOT EXISTS result_pins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
    pin TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','revoked')),
    serial TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    used_at TEXT,
    UNIQUE (student_id, term_id)
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'News',
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    subject TEXT,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    handled INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    actor TEXT,
    action TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS admissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    applicant_name TEXT NOT NULL,
    gender TEXT,
    date_of_birth TEXT,
    class_applied TEXT NOT NULL,
    guardian_name TEXT NOT NULL,
    guardian_phone TEXT NOT NULL,
    guardian_email TEXT,
    previous_school TEXT,
    address TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_results_term ON results(term_id);
  CREATE INDEX IF NOT EXISTS idx_results_student ON results(student_id);
  CREATE INDEX IF NOT EXISTS idx_terms_session ON terms(session_id);
  `);
}

/* ------------------------------------------------------------------ */
/* password helpers                                                    */
/* ------------------------------------------------------------------ */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(password, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3) return false;
  const [, salt, hash] = parts;
  const test = crypto.scryptSync(String(password), salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(test, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ------------------------------------------------------------------ */
/* grading                                                             */
/* ------------------------------------------------------------------ */
const GRADE_SCALE = [
  { min: 70, grade: 'A1', remark: 'Excellent' },
  { min: 60, grade: 'B2', remark: 'Very Good' },
  { min: 50, grade: 'B3', remark: 'Good' },
  { min: 45, grade: 'C4', remark: 'Upper Credit' },
  { min: 40, grade: 'C5', remark: 'Credit' },
  { min: 35, grade: 'C6', remark: 'Lower Credit' },
  { min: 30, grade: 'D7', remark: 'Pass' },
  { min: 25, grade: 'E8', remark: 'Lower Pass' },
  { min: 0, grade: 'F9', remark: 'Fail' },
];
function gradeFor(total) {
  const t = Number(total) || 0;
  return GRADE_SCALE.find((g) => t >= g.min) || GRADE_SCALE[GRADE_SCALE.length - 1];
}

/* ------------------------------------------------------------------ */
/* seed — initial deployment state                                    */
/* ------------------------------------------------------------------ */
const SCHOOL_DEFAULTS = {
  school_name: 'ABBA FATHER ARTS AND SCIENCE SECONDARY SCHOOL',
  school_short_name: 'AFASSS',
  school_address: 'Mpama Egbu, Owerri, Imo State.',
  school_phone: '+2348036707649',
  school_email: 'afasss@gmail.com',
  school_motto: 'Knowledge, Character, Service',
  principal_name: 'Rev. Fr. Emmanuel Nwachukwu',
  principal_title: 'Principal',
  ca1_max: '10',
  ca2_max: '10',
  ca3_max: '10',
  exam_max: '70',
  pass_mark: '40',
};

function seedSettings() {
  const insert = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(SCHOOL_DEFAULTS)) insert.run(key, value);
}

function setting(key, fallback = '') {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

function seedIfEmpty() {
  seedSettings();
  const existing = get('SELECT COUNT(*) AS n FROM users');
  if (existing && existing.n > 0) return false;
  seedAll();
  return true;
}

function seedAll() {
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);

  tx(() => {
    /* ---- users ---- */
    const insertUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)'
    );
    const superadminId = Number(insertUser.run(
      'Dr. Chinedu Amaefule', 'superadmin@afasss.ng', hashPassword('Admin@2026'), 'superadmin', '+2348036707649'
    ).lastInsertRowid);
    const principalId = Number(insertUser.run(
      'Rev. Fr. Emmanuel Nwachukwu', 'principal@afasss.ng', hashPassword('Principal@2026'), 'principal', '+2348036707649'
    ).lastInsertRowid);
    const teacherId = Number(insertUser.run(
      'Mr. Emeka Okafor', 'teacher@afasss.ng', hashPassword('Teacher@2026'), 'teacher', '+2348032114477'
    ).lastInsertRowid);

    /* ---- classes ---- */
    const insertClass = db.prepare('INSERT INTO classes (name, level, section, form_master) VALUES (?, ?, ?, ?)');
    const classes = {};
    for (const [name, level, section, master] of [
      ['JSS 1A', 'Junior Secondary', 'A', 'Mrs. Ngozi Ebere'],
      ['JSS 2A', 'Junior Secondary', 'A', 'Mr. Peter Iheanacho'],
      ['SSS 1A', 'Senior Secondary', 'Science', 'Mrs. Adaobi Nkemdirim'],
      ['SSS 2A', 'Senior Secondary', 'Arts', 'Mr. Godwin Uche'],
    ]) {
      classes[name] = Number(insertClass.run(name, level, section, master).lastInsertRowid);
    }

    /* ---- subjects ---- */
    const insertSubject = db.prepare('INSERT INTO subjects (name, code, category) VALUES (?, ?, ?)');
    const subjects = {};
    for (const [name, code, cat] of [
      ['English Language', 'ENG', 'General'],
      ['Mathematics', 'MTH', 'General'],
      ['Civic Education', 'CIV', 'General'],
      ['Computer Studies', 'CMP', 'General'],
      ['Christian Religious Studies', 'CRS', 'General'],
      ['Basic Science', 'BSC', 'Junior'],
      ['Social Studies', 'SOS', 'Junior'],
      ['Business Studies', 'BUS', 'Junior'],
      ['Biology', 'BIO', 'Science'],
      ['Physics', 'PHY', 'Science'],
      ['Chemistry', 'CHM', 'Science'],
      ['Further Mathematics', 'FMT', 'Science'],
      ['Literature-in-English', 'LIT', 'Arts'],
      ['Government', 'GOV', 'Arts'],
      ['Fine Arts', 'FAR', 'Arts'],
      ['Agricultural Science', 'AGR', 'General'],
    ]) {
      subjects[code] = Number(insertSubject.run(name, code, cat).lastInsertRowid);
    }

    const classSubjects = {
      'JSS 1A': ['ENG', 'MTH', 'CIV', 'CMP', 'CRS', 'BSC', 'SOS', 'BUS', 'AGR'],
      'JSS 2A': ['ENG', 'MTH', 'CIV', 'CMP', 'CRS', 'BSC', 'SOS', 'BUS', 'AGR'],
      'SSS 1A': ['ENG', 'MTH', 'CIV', 'CMP', 'BIO', 'PHY', 'CHM', 'FMT', 'AGR'],
      'SSS 2A': ['ENG', 'MTH', 'CIV', 'LIT', 'GOV', 'CRS', 'BIO', 'AGR', 'FAR'],
    };
    const insertClassSubject = db.prepare('INSERT INTO class_subjects (class_id, subject_id) VALUES (?, ?)');
    for (const [className, codes] of Object.entries(classSubjects)) {
      for (const code of codes) insertClassSubject.run(classes[className], subjects[code]);
    }

    /* ---- teacher assignments ---- */
    const extraTeachers = [
      ['Mrs. Adaobi Nkemdirim', 'adaobi@afasss.ng', 'Teacher@2026'],
      ['Mr. Godwin Uche', 'godwin@afasss.ng', 'Teacher@2026'],
      ['Mrs. Ngozi Ebere', 'ngozi@afasss.ng', 'Teacher@2026'],
    ];
    const teacherIds = [teacherId];
    for (const [name, email, pass] of extraTeachers) {
      teacherIds.push(Number(insertUser.run(name, email, hashPassword(pass), 'teacher', '+2348030000000').lastInsertRowid));
    }
    const insertAssign = db.prepare('INSERT INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?)');
    for (const className of Object.keys(classSubjects)) {
      for (const code of classSubjects[className]) {
        // Mr. Okafor takes Mathematics + Computer Studies everywhere; others share the rest.
        const assignedTo = ['MTH', 'CMP'].includes(code) ? teacherId : teacherIds[1 + ((code.charCodeAt(0) + code.charCodeAt(1)) % 3)];
        insertAssign.run(assignedTo, classes[className], subjects[code]);
      }
    }

    /* ---- academic sessions ---- */
    const insertSession = db.prepare(
      'INSERT INTO academic_sessions (name, start_date, end_date, status, created_by) VALUES (?, ?, ?, ?, ?)'
    );
    const priorSessionId = Number(insertSession.run('2025/2026', '2025-09-15', '2026-07-17', 'closed', principalId).lastInsertRowid);
    const currentSessionId = Number(insertSession.run('2026/2027', '2026-09-14', '2027-07-16', 'current', principalId).lastInsertRowid);

    /* ---- terms ---- */
    const insertTerm = db.prepare(`
      INSERT INTO terms (session_id, name, sequence, start_date, end_date, status, result_status, results_open, is_current, published_at, closed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    const priorTerms = {};
    const priorTermSpec = [
      ['First Term', 1, '2025-09-15', '2025-12-19'],
      ['Second Term', 2, '2026-01-12', '2026-03-27'],
      ['Third Term', 3, '2026-04-20', '2026-07-17'],
    ];
    priorTermSpec.forEach(([name, seq, start, end], i) => {
      priorTerms[seq] = Number(insertTerm.run(
        priorSessionId, name, seq, start, end, 'closed', 'published', 0, 0,
        `${end} 10:00:00`, `${end} 12:00:00`
      ).lastInsertRowid);
    });

    // Initial deployment state: 2026/2027 First Term — current, awaiting result upload, unpublished.
    const currentTermId = Number(insertTerm.run(
      currentSessionId, 'First Term', 1, '2026-09-14', '2026-12-18',
      'active', 'awaiting_upload', 1, 1, null, null
    ).lastInsertRowid);
    const secondTermId = Number(insertTerm.run(
      currentSessionId, 'Second Term', 2, '2027-01-11', '2027-03-26',
      'upcoming', 'awaiting_upload', 0, 0, null, null
    ).lastInsertRowid);
    insertTerm.run(currentSessionId, 'Third Term', 3, '2027-04-19', '2027-07-16',
      'upcoming', 'awaiting_upload', 0, 0, null, null);

    /* ---- students ---- */
    const insertStudent = db.prepare(`
      INSERT INTO students (user_id, reg_no, full_name, class_id, gender, date_of_birth, guardian_name, guardian_phone, address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertUserStudent = db.prepare(
      'INSERT INTO users (name, email, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)'
    );

    const roster = {
      'JSS 1A': ['Adaeze Okonkwo', 'Ifeanyi Nwosu', 'Chiamaka Obi', 'Samuel Eke', 'Blessing Uzoma',
        'Kelechi Anaele', 'Precious Nnamdi', 'Daniel Chukwu', 'Esther Akpan', 'Michael Opara',
        'Grace Ofoegbu', 'Victor Nwankwo'],
      'JSS 2A': ['Onyinye Duru', 'Chukwuemeka Nwafor', 'Favour Ibe', 'Timothy Alozie', 'Mercy Ezenwa',
        'Joseph Umunna', 'Ruth Anyanwu', 'Peter Onwuka'],
      'SSS 1A': ['Nneka Ejiogu', 'Obinna Agu', 'Chidinma Okere', 'Emmanuel Ndukwe', 'Sarah Aneke',
        'Henry Ugochukwu', 'Janet Okoli', 'Bright Ihedioha', 'Maryclaret Nsofor', 'Collins Ogundu'],
      'SSS 2A': ['Amara Okwuosa', 'Chisom Nwadike', 'Tobias Ekeh', 'Uche Nwaneri', 'Faith Egbunike',
        'Solomon Ajaero', 'Ifunanya Obieze', 'David Anyiam'],
    };

    const students = [];
    let counter = 0;
    for (const [className, names] of Object.entries(roster)) {
      for (const fullName of names) {
        counter += 1;
        const year = className.startsWith('JSS') ? '2026' : '2025';
        const regNo = `AFASSS/${year}/${String(counter).padStart(3, '0')}`;
        const emailSlug = fullName.toLowerCase().replace(/[^a-z]+/g, '.');
        let userId = null;
        if (counter <= 3) {
          // three demo student accounts
          userId = Number(insertUserStudent.run(
            fullName, `${emailSlug}@student.afasss.ng`, hashPassword('Student@2026'), 'student',
            `+23480${String(30000000 + counter * 137)}`
          ).lastInsertRowid);
        }
        const id = Number(insertStudent.run(
          userId, regNo, fullName, classes[className],
          counter % 2 === 0 ? 'Male' : 'Female',
          `20${counter % 3 === 0 ? '11' : '10'}-0${(counter % 9) + 1}-1${counter % 9}`,
          `Mr./Mrs. ${fullName.split(' ').slice(-1)[0]}`, `+23480${String(31000000 + counter * 211)}`,
          'Owerri, Imo State'
        ).lastInsertRowid);
        students.push({ id, userId, regNo, fullName, className, classId: classes[className] });
      }
    }

    /* ---- historical results for the closed 2025/2026 session ---- */
    const insertResult = db.prepare(`
      INSERT INTO results (student_id, class_id, subject_id, session_id, term_id,
        ca1, ca2, ca3, exam, total, grade, grade_remark, status, entered_by, submitted_at, approved_by, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    // deterministic pseudo random generator
    let seedNum = 20260914;
    const rnd = () => {
      seedNum = (seedNum * 1103515245 + 12345) % 2147483648;
      return seedNum / 2147483648;
    };

    for (const student of students) {
      const codes = classSubjects[student.className];
      const ability = 0.34 + rnd() * 0.5; // per-student ability factor
      for (const seq of [1, 2, 3]) {
        const termId = priorTerms[seq];
        for (const code of codes) {
          const ca1 = Math.round(3 + rnd() * 7);
          const ca2 = Math.round(3 + rnd() * 7);
          const ca3 = Math.round(3 + rnd() * 7);
          const examPct = Math.min(0.96, Math.max(0.16, ability * (0.72 + rnd() * 0.46)));
          const exam = Math.round(examPct * 70);
          const total = ca1 + ca2 + ca3 + exam;
          const g = gradeFor(total);
          insertResult.run(
            student.id, student.classId, subjects[code], priorSessionId, termId,
            ca1, ca2, ca3, exam, total, g.grade, g.remark, 'published', teacherId,
            '2026-07-10 09:00:00', principalId, '2026-07-15 11:00:00'
          );
        }
        // principal remark for each student / term
        const avg = get(
          'SELECT ROUND(AVG(total), 2) AS avg FROM results WHERE student_id = ? AND term_id = ?',
          student.id, termId
        ).avg;
        const remark = avg >= 75 ? 'An outstanding performance. Keep the standard high.'
          : avg >= 60 ? 'A very good result. You can still do better.'
          : avg >= 50 ? 'A good result with room for improvement in weaker subjects.'
          : 'Fair performance. Greater focus is required next term.';
        run(
          `INSERT INTO term_summaries (student_id, term_id, principal_remark, published_at, published_by)
           VALUES (?, ?, ?, ?, ?)`,
          student.id, termId, remark, '2026-07-17 10:00:00', principalId
        );
      }
    }

    /* ---- result PINs for the demo student accounts on the published session ---- */
    const insertPin = db.prepare(`
      INSERT INTO result_pins (student_id, term_id, pin, status, serial, created_by)
      VALUES (?, ?, ?, 'active', ?, ?)`);
    const demoStudents = students.filter((s) => s.userId);
    demoStudents.forEach((student, idx) => {
      for (const seq of [1, 2, 3]) {
        const pin = `${String(4800 + idx * 31 + seq).padStart(4, '0')}-${String(9376 + idx * 17 + seq).padStart(4, '0')}`;
        insertPin.run(student.id, priorTerms[seq], pin, `AFS/${priorTerms[seq]}/${String(student.id).padStart(4, '0')}`, principalId);
      }
    });
    // Demo student #1's PIN for the current (unpublished) term as well, so the gate can be demonstrated.
    insertPin.run(demoStudents[0].id, currentTermId, '2026-0001', `AFS/${currentTermId}/${String(demoStudents[0].id).padStart(4, '0')}`, principalId);

    /* ---- announcements ---- */
    const insertAnn = db.prepare('INSERT INTO announcements (title, body, category, created_at) VALUES (?, ?, ?, ?)');
    insertAnn.run(
      '2026/2027 Academic Session Now Open',
      'The 2026/2027 academic session has commenced. All students are to resume on Monday, 14 September 2026 for the First Term. Registration closes on 30 September 2026.',
      'Academics', '2026-09-01 08:00:00'
    );
    insertAnn.run(
      'First Term Result Upload Window',
      'Subject teachers are to upload First Term continuous assessment and examination scores between 7 and 16 December 2026. Results will be reviewed by the Principal before publication.',
      'Examinations', '2026-11-28 09:30:00'
    );
    insertAnn.run(
      'Inter-House Sports Festival',
      'The annual Inter-House Sports Festival holds on 12 February 2027 at the school field, Mpama Egbu. Parents and guardians are cordially invited.',
      'Events', '2026-11-20 14:00:00'
    );
    insertAnn.run(
      'New Science Laboratory Commissioned',
      'A fully equipped Physics and Chemistry laboratory has been commissioned to strengthen practical science instruction for our senior students.',
      'Facilities', '2026-10-15 11:00:00'
    );
    insertAnn.run(
      'Admission into JSS 1 and SSS 1 for 2026/2027',
      'Entrance examination and interviews for prospective students hold every last Saturday of the month. Application forms are available at the school office.',
      'Admissions', '2026-09-10 10:00:00'
    );

    run('INSERT INTO audit_log (user_id, actor, action, details) VALUES (?, ?, ?, ?)',
      null, 'system', 'initial_seed',
      'Initial deployment state created: 2026/2027 First Term (Awaiting Result Upload), 2025/2026 archived with published results.');
  });
}

/** Wipe all data (used by `npm run seed` to restore the initial deployment state). */
function wipeAll() {
  const tables = ['result_pins', 'term_summaries', 'results', 'admissions', 'contact_messages',
    'announcements', 'audit_log', 'teacher_assignments', 'class_subjects', 'students',
    'terms', 'academic_sessions', 'subjects', 'classes', 'sessions_tbl', 'users', 'settings'];
  db.exec('PRAGMA foreign_keys = OFF;');
  for (const t of tables) {
    try { db.exec(`DELETE FROM ${t}`); } catch (_) { /* table may not exist yet */ }
    try { db.exec(`DELETE FROM sqlite_sequence WHERE name = '${t}'`); } catch (_) { /* no autoincrement */ }
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

migrate();
let seeded = false;
if (process.argv.includes('--reseed')) {
  wipeAll();
  seedAll();
  seeded = true;
  console.log('Database reseeded to the initial deployment state.');
} else {
  seeded = seedIfEmpty();
}
run('DELETE FROM sessions_tbl WHERE expires_at <= ?', new Date().toISOString());

module.exports = {
  db, DB_FILE, all, get, run, tx,
  hashPassword, verifyPassword,
  GRADE_SCALE, gradeFor,
  setting, SCHOOL_DEFAULTS, seeded,
};
