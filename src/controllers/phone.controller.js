// Ganti No. WhatsApp sendiri dengan verifikasi OTP yang dikirim lewat WhatsApp ke nomor baru.
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { normalizePhone } from '../utils/identity.js';
import { sendWhatsApp } from '../utils/whatsapp.js';
import { USER_SELECT, toPublicUser } from './users.controller.js';

const OTP_MINUTES = 5;
const RESEND_SECONDS = 60;
const MAX_ATTEMPTS = 5;

async function findUser(id) {
  const [[user]] = await pool.query(`${USER_SELECT} WHERE u.id = ?`, [id]);
  return user;
}

async function assertPhoneFree(noWa, userId) {
  const [[taken]] = await pool.query('SELECT id FROM users WHERE no_wa = ? AND id <> ?', [noWa, userId]);
  if (taken) throw new HttpError(422, 'Nomor ini sudah dipakai akun lain', { no_wa: 'Nomor ini sudah dipakai akun lain' });
}

// Konfirmasi pemilik akun: PIN di portal warga, password di panel pengurus.
async function assertCredential(user, req) {
  const staff = req.user.portal === 'pengurus';
  const secret = staff ? req.body.current_password : req.body.current_pin;
  const hash = staff ? user.password_hash : user.pin_hash;
  if (!secret || !hash || !(await bcrypt.compare(String(secret), hash))) {
    const field = staff ? 'current_password' : 'current_pin';
    throw new HttpError(422, `${staff ? 'Password' : 'PIN'} tidak sesuai`, { [field]: `${staff ? 'Password' : 'PIN'} tidak sesuai` });
  }
}

export async function requestOtp(req, res) {
  const user = await findUser(req.user.sub);
  await assertCredential(user, req);

  const noWa = normalizePhone(req.body.no_wa);
  if (!/^08\d{7,12}$/.test(noWa || '')) throw new HttpError(422, 'Format No. WhatsApp tidak valid', { no_wa: 'Gunakan format 08xxxxxxxxxx' });
  if (noWa === user.no_wa) throw new HttpError(422, 'Nomor baru sama dengan nomor saat ini', { no_wa: 'Nomor baru sama dengan nomor saat ini' });
  await assertPhoneFree(noWa, user.id);

  const [[pending]] = await pool.query(
    'SELECT TIMESTAMPDIFF(SECOND, sent_at, NOW()) AS elapsed FROM phone_change_otps WHERE user_id = ?',
    [user.id]
  );
  if (pending && pending.elapsed < RESEND_SECONDS) {
    throw new HttpError(429, `Tunggu ${RESEND_SECONDS - pending.elapsed} detik sebelum meminta kode baru`);
  }

  const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await pool.query(
    `REPLACE INTO phone_change_otps (user_id, no_wa, otp_hash, attempts, sent_at, expires_at)
     VALUES (?, ?, ?, 0, NOW(), DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
    [user.id, noWa, await bcrypt.hash(otp, 10), OTP_MINUTES]
  );
  const sent = await sendWhatsApp(noWa, [
    `Kode OTP ganti No. WhatsApp akun *${user.nama}*:`,
    '',
    `*${otp}*`,
    '',
    `Berlaku ${OTP_MINUTES} menit. Jangan berikan kode ini kepada siapa pun, termasuk pengurus.`,
  ].join('\n'));
  if (!sent) {
    await pool.query('DELETE FROM phone_change_otps WHERE user_id = ?', [user.id]);
    throw new HttpError(503, 'Kode OTP gagal dikirim ke WhatsApp. Pastikan nomor aktif di WhatsApp, lalu coba lagi');
  }
  res.json({ message: `Kode OTP dikirim ke WhatsApp ${noWa}`, no_wa: noWa, expires_in: OTP_MINUTES * 60, resend_in: RESEND_SECONDS });
}

export async function verifyOtp(req, res) {
  const [[pending]] = await pool.query(
    'SELECT *, expires_at < NOW() AS expired FROM phone_change_otps WHERE user_id = ?',
    [req.user.sub]
  );
  if (!pending) throw new HttpError(422, 'Belum ada permintaan kode OTP. Kirim kode terlebih dahulu');
  if (pending.expired || pending.attempts >= MAX_ATTEMPTS) {
    await pool.query('DELETE FROM phone_change_otps WHERE user_id = ?', [req.user.sub]);
    throw new HttpError(422, pending.expired ? 'Kode OTP sudah kedaluwarsa, minta kode baru' : 'Terlalu banyak percobaan salah, minta kode baru');
  }
  if (!(await bcrypt.compare(String(req.body.otp), pending.otp_hash))) {
    await pool.query('UPDATE phone_change_otps SET attempts = attempts + 1 WHERE user_id = ?', [req.user.sub]);
    const left = MAX_ATTEMPTS - pending.attempts - 1;
    throw new HttpError(422, `Kode OTP salah${left > 0 ? `, sisa ${left} percobaan` : ''}`, { otp: 'Kode OTP salah' });
  }

  const before = await findUser(req.user.sub);
  await assertPhoneFree(pending.no_wa, before.id);
  await pool.query('UPDATE users SET no_wa = ? WHERE id = ?', [pending.no_wa, before.id]);
  await pool.query('DELETE FROM phone_change_otps WHERE user_id = ?', [before.id]);

  // Pemberitahuan ke nomor lama, agar pemilik tahu bila penggantian ini bukan dari dirinya.
  if (before.no_wa) {
    sendWhatsApp(before.no_wa, `No. WhatsApp akun *${before.nama}* telah diganti ke ${pending.no_wa}. Bila Anda tidak merasa mengganti, segera hubungi pengurus RT.`);
  }
  const user = await findUser(before.id);
  res.json({ message: 'No. WhatsApp berhasil diganti', user: { ...toPublicUser(user), portal: req.user.portal } });
}
