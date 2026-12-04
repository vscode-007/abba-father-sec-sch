'use strict';
const express = require('express');
const { all, get, run, hashPassword } = require('../db');
const portal = require('../lib/portal');
const { requireRole } = require('../lib/auth');

const router = express.Router();
const superOnly = requireRole('superadmin');

router.get('/admin', superOnly, (req, res) => {
  const session = portal.getCurrentSession();
  const dashboard = session ? portal.sessionDashboard(session.id) : null;
  res.render('portal/admin/dashboard', {
    layout: 'layouts/app',
    pageTitle: 'SuperAdmin Dashboard',
    topbarTitle: 'SuperAdmin Dashboard',
    dashboard,
    users: all('SELECT * FROM users ORDER BY role, name'),
    stats: {
      users: get('SELECT COUNT(*) AS n FROM users').n,
      students: get('SELECT COUNT(*) AS n FROM students').n,
      results: get('SELECT COUNT(*) AS n FROM results').n,
      sessions: get('SELECT COUNT(*) AS n FROM academic_sessions').n,
      enquiries: get('SELECT COUNT(*) AS n FROM contact_messages WHERE handled = 0').n,
      admissions: get('SELECT COUNT(*) AS n FROM admissions WHERE status = ?', 'pending').n,
    },
    audit: all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 12'),
  });
});

router.get('/admin/users', superOnly, (req, res) => {
  res.render('portal/admin/users', {
    layout: 'layouts/app', pageTitle: 'User Accounts', topbarTitle: 'User Accounts',
    users: all('SELECT * FROM users ORDER BY role, name'),
  });
});

router.post('/admin/users', superOnly, (req, res) => {
  const b = req.body;
  const email = String(b.email || '').trim().toLowerCase();
  if (!b.name || !email || !b.password) { res.flash('danger', 'Name, email and password are required.'); return res.redirect('/admin/users'); }
  if (get('SELECT id FROM users WHERE lower(email) = ?', email)) { res.flash('danger', 'That email address is already registered.'); return res.redirect('/admin/users'); }
  run('INSERT INTO users (name, email, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)',
    b.name, email, hashPassword(b.password), b.role || 'teacher', b.phone || null);
  portal.audit(req.user, 'user_created', `${b.name} <${email}> as ${b.role}`);
  res.flash('ok', `Account created for ${b.name}.`);
  res.redirect('/admin/users');
});

router.post('/admin/users/:id/action', superOnly, (req, res) => {
  const id = Number(req.params.id);
  const u = get('SELECT * FROM users WHERE id = ?', id);
  if (!u) { res.flash('danger', 'User not found.'); return res.redirect('/admin/users'); }
  if (req.body.action === 'suspend') {
    run(`UPDATE users SET status = 'suspended' WHERE id = ?`, id);
    res.flash('warn', `${u.name}'s account has been suspended.`);
  } else if (req.body.action === 'activate') {
    run(`UPDATE users SET status = 'active' WHERE id = ?`, id);
    res.flash('ok', `${u.name}'s account is active again.`);
  } else if (req.body.action === 'reset-password') {
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(req.body.password || 'AFASSS@2026'), id);
    res.flash('ok', `Password reset for ${u.name}.`);
  }
  portal.audit(req.user, `user_${req.body.action}`, `${u.name} (#${id})`);
  res.redirect('/admin/users');
});

router.get('/admin/audit', superOnly, (req, res) => {
  res.render('portal/admin/audit', {
    layout: 'layouts/app', pageTitle: 'Activity Log', topbarTitle: 'Activity Log',
    rows: all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300'),
  });
});

router.get('/admin/enquiries', superOnly, (req, res) => {
  res.render('portal/admin/enquiries', {
    layout: 'layouts/app', pageTitle: 'Enquiries', topbarTitle: 'Enquiries & Applications',
    messages: all('SELECT * FROM contact_messages ORDER BY id DESC'),
    admissions: all('SELECT * FROM admissions ORDER BY id DESC'),
  });
});

router.post('/admin/enquiries/:id/handled', superOnly, (req, res) => {
  run('UPDATE contact_messages SET handled = 1 WHERE id = ?', Number(req.params.id));
  res.flash('ok', 'Enquiry marked as handled.');
  res.redirect('/admin/enquiries');
});

module.exports = router;
