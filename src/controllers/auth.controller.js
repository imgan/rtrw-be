import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { parsePermissions } from '../config/permissions.js';
import { HttpError } from '../utils/httpError.js';
import { isNik, isWeakPassword, isWeakPin, normalizePhone } from '../utils/identity.js';
import { USER_SELECT, toPublicUser } from './users.controller.js';

// `ver` mengikat token ke token_version; menaikkan versi membatalkan semua token lama akun itu.
const signToken = (user, portal, remember) =>
  jwt.sign({ sub: user.id, role: user.role_slug, portal, ver: user.token_version }, process.env.JWT_SECRET, {
    expiresIn: remember ? process.env.JWT_REMEMBER_EXPIRES_IN || '30d' : process.env.JWT_EXPIRES_IN || '8h',
  });

/** Kredensial yang wajib diganti untuk portal yang sedang dipakai, atau null. */
export const pendingChange = (user, portal) =>
  portal === 'pengurus' ? (user.must_change_password ? 'password' : null) : user.must_change_pin ? 'pin' : null;

const sessionUser = (row, portal) => ({ ...toPublicUser(row), portal, must_change: pendingChange(row, portal) });

async function findForLogin(where, value) {
  const [rows] = await pool.query(`${USER_SELECT} WHERE ${where} = ? LIMIT 1`, [value]);
  return rows[0];
}

// Dibandingkan saat akun tidak ditemukan, agar waktu respons tidak membocorkan akun mana yang terdaftar.
const DUMMY_HASH = bcrypt.hashSync('akun-tidak-ada', 10);

// Kunci sementara per akun (bukan per IP), supaya tebakan PIN dari banyak IP tetap terbatas.
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map();

function assertNotLocked(key) {
  const entry = failures.get(key);
  if (entry && entry.until > Date.now()) {
    throw new HttpError(429, 'Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam 15 menit.');
  }
}
function recordFailure(key) {
  const now = Date.now();
  if (failures.size > 10_000) for (const [k, v] of failures) if (v.expires <= now) failures.delete(k);
  const entry = failures.get(key);
  const count = entry && entry.expires > now ? entry.count + 1 : 1;
  failures.set(key, { count, expires: now + LOCK_MS, until: count >= MAX_FAILURES ? now + LOCK_MS : 0 });
}

/**
 * portal "pengurus": username + password, role wajib punya minimal satu hak akses CMS.
 * portal "warga":    NIK / No. WhatsApp + PIN 6 digit.
 */
export async function login(req, res) {
  const { portal = 'warga', remember = false } = req.body;
  const isStaff = portal === 'pengurus';
  let user;
  let lockKey;
  let secret;

  if (isStaff) {
    const username = String(req.body.username).trim().toLowerCase();
    lockKey = `pengurus:${username}`;
    assertNotLocked(lockKey);
    user = await findForLogin('u.username', username);
    secret = String(req.body.password);
    const valid = await bcrypt.compare(secret, user?.password_hash || DUMMY_HASH);
    if (!valid || !user?.password_hash) {
      recordFailure(lockKey);
      throw new HttpError(401, 'Username atau password salah');
    }
    if (parsePermissions(user.role_permissions).length === 0) {
      throw new HttpError(403, 'Role akun ini tidak memiliki akses ke panel pengurus');
    }
  } else {
    const id = String(req.body.identifier).trim();
    const nik = isNik(id);
    const key = nik ? id : normalizePhone(id);
    lockKey = `warga:${key}`;
    assertNotLocked(lockKey);
    user = await findForLogin(nik ? 'u.nik' : 'u.no_wa', key);
    secret = String(req.body.pin);
    const valid = await bcrypt.compare(secret, user?.pin_hash || DUMMY_HASH);
    if (!valid || !user) {
      recordFailure(lockKey);
      throw new HttpError(401, 'NIK / No. WhatsApp atau PIN salah');
    }
  }
  failures.delete(lockKey);

  if (!user.is_active || user.keberadaan !== 'netap') {
    throw new HttpError(403, 'Akun Anda dinonaktifkan. Silakan hubungi pengurus RT');
  }

  // PIN/password yang bisa ditebak (mis. dari NIK atau tanggal lahir) wajib diganti sebelum memakai aplikasi.
  const weakColumn = isStaff
    ? isWeakPassword(secret, user) && 'must_change_password'
    : isWeakPin(secret, user) && 'must_change_pin';
  if (weakColumn) user[weakColumn] = 1;

  await pool.query(`UPDATE users SET last_login_at = NOW()${weakColumn ? `, ${weakColumn} = 1` : ''} WHERE id = ?`, [user.id]);
  res.json({
    message: `Selamat datang, ${user.nama}`,
    token: signToken(user, portal, remember),
    token_type: 'Bearer',
    user: sessionUser(user, portal),
  });
}

export async function me(req, res) {
  res.json({ user: sessionUser(await findForLogin('u.id', req.user.sub), req.user.portal) });
}

// Setelah kredensial diganti, semua sesi lain dibatalkan dan sesi ini diberi token baru.
async function rotateSession(req, res, column, message) {
  await pool.query(`UPDATE users SET ${column} = 0, token_version = token_version + 1 WHERE id = ?`, [req.user.sub]);
  const user = await findForLogin('u.id', req.user.sub);
  res.json({
    message,
    token: signToken(user, req.user.portal, Boolean(req.body.remember)),
    user: sessionUser(user, req.user.portal),
  });
}

export async function changePin(req, res) {
  const { current_pin, new_pin } = req.body;
  const user = await findForLogin('u.id', req.user.sub);
  if (!(await bcrypt.compare(String(current_pin), user.pin_hash))) {
    throw new HttpError(422, 'PIN lama tidak sesuai', { current_pin: 'PIN lama tidak sesuai' });
  }
  if (String(new_pin) === String(current_pin)) {
    throw new HttpError(422, 'PIN baru harus berbeda dari PIN lama', { new_pin: 'PIN baru harus berbeda dari PIN lama' });
  }
  if (isWeakPin(new_pin, user)) {
    throw new HttpError(422, 'PIN terlalu mudah ditebak', { new_pin: 'Jangan memakai tanggal lahir, bagian NIK/No. WA, atau angka berurutan/berulang' });
  }
  await pool.query('UPDATE users SET pin_hash = ? WHERE id = ?', [await bcrypt.hash(String(new_pin), 10), user.id]);
  await rotateSession(req, res, 'must_change_pin', 'PIN berhasil diubah');
}

export async function changePassword(req, res) {
  const { current_password, new_password } = req.body;
  const user = await findForLogin('u.id', req.user.sub);
  if (!user.password_hash || !(await bcrypt.compare(String(current_password), user.password_hash))) {
    throw new HttpError(422, 'Password lama tidak sesuai', { current_password: 'Password lama tidak sesuai' });
  }
  if (String(new_password) === String(current_password)) {
    throw new HttpError(422, 'Password baru harus berbeda dari password lama', { new_password: 'Password baru harus berbeda dari password lama' });
  }
  if (isWeakPassword(new_password, user)) {
    throw new HttpError(422, 'Password terlalu mudah ditebak', { new_password: 'Jangan memakai NIK, No. WA, username, atau password umum' });
  }
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(String(new_password), 10), user.id]);
  await rotateSession(req, res, 'must_change_password', 'Password berhasil diubah');
}
