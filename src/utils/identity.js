import { randomInt } from 'node:crypto';

// Normalisasi nomor WhatsApp ke format 08xxxxxxxxxx.
export function normalizePhone(value) {
  if (!value) return null;
  let digits = String(value).replace(/\D/g, '');
  if (digits.startsWith('62')) digits = '0' + digits.slice(2);
  else if (digits.startsWith('8')) digits = '0' + digits;
  return digits || null;
}

export const isNik = (value) => /^\d{16}$/.test(String(value || '').trim());

/** PIN 6 digit acak; dipakai untuk akun baru dan reset agar tidak bisa ditebak dari data diri. */
export const randomPin = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
/** Password sementara tanpa karakter yang mudah tertukar (0/O, 1/l/I). */
export const randomPassword = (length = 12) =>
  Array.from({ length }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join('');

// DDMMYY dari tanggal lahir (format YYYY-MM-DD).
function birthdatePin(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || '');
  return m ? `${m[3]}${m[2]}${m[1].slice(2)}` : null;
}

// NIK digit 7–12 = DDMMYY tanggal lahir; untuk perempuan DD ditambah 40.
function nikBirthPin(nik) {
  if (!isNik(nik)) return null;
  const dd = Number(nik.slice(6, 8));
  return String(dd > 40 ? dd - 40 : dd).padStart(2, '0') + nik.slice(8, 12);
}

const isRunOrRepeat = (pin) => {
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((v, i) => v - d[i]);
  return steps.every((s) => s === 0) || steps.every((s) => s === 1) || steps.every((s) => s === -1);
};

/** PIN yang bisa ditebak dari data diri (NIK, tanggal lahir, No. WA) atau pola umum. */
export function isWeakPin(pin, user = {}) {
  const value = String(pin);
  const derived = [
    birthdatePin(user.tanggal_lahir),
    nikBirthPin(user.nik),
    user.nik?.slice(-6),
    user.no_wa?.slice(-6),
  ];
  return isRunOrRepeat(value) || ['123123', '112233', '121212'].includes(value) || derived.includes(value);
}

const COMMON_PASSWORDS = ['password', 'password1', 'password123', '12345678', '123456789', 'qwerty123', 'admin123', 'admin@rt04', 'dummy@123'];

/** Password lemah: sama dengan data diri / username, atau termasuk daftar umum. */
export function isWeakPassword(password, user = {}) {
  const value = String(password).toLowerCase();
  const personal = [user.nik, user.no_wa, user.username].filter(Boolean).map((v) => String(v).toLowerCase());
  return value.length < 8 || COMMON_PASSWORDS.includes(value) || personal.includes(value);
}
