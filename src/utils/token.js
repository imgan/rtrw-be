import jwt from 'jsonwebtoken';

const REMEMBER_THRESHOLD_SECONDS = 24 * 60 * 60;

/**
 * Token sesi. `ver` mengikat token ke token_version (dinaikkan = semua token lama batal),
 * `rem` menandai sesi "ingat saya" agar perpanjangan memakai masa berlaku yang sama.
 */
export const signToken = (user, portal, remember) =>
  jwt.sign({ sub: user.id, role: user.role_slug, portal, ver: user.token_version, rem: Boolean(remember) }, process.env.JWT_SECRET, {
    expiresIn: remember ? process.env.JWT_REMEMBER_EXPIRES_IN || '30d' : process.env.JWT_EXPIRES_IN || '8h',
  });

/** Sesi aktif diperpanjang otomatis saat sisa masa berlakunya kurang dari separuh. */
export function shouldRenew(payload) {
  const lifetime = payload.exp - payload.iat;
  return payload.exp - Date.now() / 1000 < lifetime / 2;
}

// Token lama belum punya `rem`; tebak dari panjang masa berlakunya.
export const isRemembered = (payload) => payload.rem ?? payload.exp - payload.iat > REMEMBER_THRESHOLD_SECONDS;
