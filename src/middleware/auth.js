import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { hasPermission, parsePermissions } from '../config/permissions.js';
import { HttpError } from '../utils/httpError.js';
import { isRemembered, shouldRenew, signToken } from '../utils/token.js';

// Verifikasi JWT lalu muat role & hak akses terbaru dari database,
// sehingga perubahan role / penonaktifan akun berlaku tanpa menunggu token kedaluwarsa.
export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new HttpError(401, 'Sesi tidak ditemukan, silakan masuk kembali'));
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return next(new HttpError(401, 'Sesi telah berakhir, silakan masuk kembali'));
  }

  const [rows] = await pool.query(
    `SELECT u.id, u.nama, u.is_active, u.keberadaan, u.token_version, u.must_change_pin, u.must_change_password,
       u.role_id, r.slug AS role, r.permissions
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?`,
    [payload.sub]
  );
  const user = rows[0];
  if (!user || !user.is_active || user.keberadaan !== 'netap') return next(new HttpError(401, 'Akun tidak ditemukan atau dinonaktifkan'));
  // Token dari sebelum reset/ganti kredensial (versi berbeda) tidak berlaku lagi.
  if (payload.ver !== user.token_version) return next(new HttpError(401, 'Sesi telah berakhir, silakan masuk kembali'));

  const portal = payload.portal === 'pengurus' ? 'pengurus' : 'warga';
  // Hanya password pengurus yang bisa wajib diganti; PIN warga tidak memblokir pemakaian aplikasi.
  const mustChange = portal === 'pengurus' && user.must_change_password;
  // Selama kredensial sementara belum diganti, hanya endpoint akun (/api/auth/*) yang boleh dipakai.
  if (mustChange && !req.originalUrl.startsWith('/api/auth/')) {
    return next(new HttpError(403, 'Ganti PIN / password Anda terlebih dahulu', undefined, 'MUST_CHANGE_CREDENTIAL'));
  }

  // Sesi yang masih dipakai diperpanjang lewat header, sehingga pengguna aktif tidak tiba-tiba keluar.
  if (shouldRenew(payload)) {
    res.set('X-Session-Token', signToken({ id: user.id, role_slug: user.role, token_version: user.token_version }, portal, isRemembered(payload)));
  }

  req.user = { sub: user.id, nama: user.nama, role: user.role, role_id: user.role_id, portal, permissions: parsePermissions(user.permissions) };
  next();
}

/** Lolos bila pengguna memiliki salah satu hak akses yang disebut (atau '*'). */
export const authorize = (...keys) => (req, _res, next) => {
  if (!req.user || !keys.some((k) => hasPermission(req.user.permissions, k))) {
    return next(new HttpError(403, 'Anda tidak memiliki akses ke fitur ini'));
  }
  next();
};
