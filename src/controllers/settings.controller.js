import { pool } from '../config/db.js';
import { HOME_DEFAULTS } from '../config/homeDefaults.js';
import { STRUKTUR_DEFAULTS } from '../config/strukturDefaults.js';
import { HttpError } from '../utils/httpError.js';
import { SAFE_FILE_PATH } from '../utils/paths.js';

// Setiap key settings punya nilai bawaan; nilai tersimpan digabung di atasnya per section.
const REGISTRY = {
  home: {
    defaults: HOME_DEFAULTS,
    message: 'Konten beranda berhasil disimpan',
    files: ['siaga.gambar', 'wilayah.gambar_denah'],
    phones: ['whatsapp.nomor'],
  },
  struktur: { defaults: STRUKTUR_DEFAULTS, message: 'Pengaturan struktur berhasil disimpan', files: ['sk.file'] },
};

function entry(key) {
  const found = REGISTRY[key];
  if (!found) throw new HttpError(404, 'Pengaturan tidak ditemukan');
  return found;
}

export async function getSettings(key) {
  const { defaults } = entry(key);
  const [rows] = await pool.query('SELECT `value` FROM settings WHERE `key` = ?', [key]);
  let stored = {};
  try {
    stored = rows[0] ? JSON.parse(rows[0].value) : {};
  } catch {
    stored = {};
  }
  const result = {};
  for (const [section, values] of Object.entries(defaults)) {
    result[section] = { ...values, ...(stored[section] || {}) };
  }
  return result;
}

export const getHomeSettings = () => getSettings('home');

// Hanya menyimpan section & field yang dikenal; tipe angka mengikuti nilai bawaan.
// Field berkas (files) wajib berupa path unggahan/aset, agar tidak bisa diisi URL javascript: dan sejenisnya.
function sanitize({ defaults, files = [], phones = [] }, body) {
  const clean = {};
  for (const [section, values] of Object.entries(defaults)) {
    clean[section] = {};
    for (const [key, def] of Object.entries(values)) {
      const value = body?.[section]?.[key];
      if (value === undefined || value === null) continue;
      clean[section][key] = typeof def === 'number' ? Number(value) || 0 : String(value).trim().slice(0, 2000);
      if (files.includes(`${section}.${key}`) && clean[section][key] && !SAFE_FILE_PATH.test(clean[section][key])) {
        throw new HttpError(422, 'Berkas harus diunggah melalui formulir', { [`${section}.${key}`]: 'Alamat berkas tidak valid' });
      }
      if (phones.includes(`${section}.${key}`) && clean[section][key] && !/^(\+?62|0)8[\d\s-]{7,15}$/.test(clean[section][key])) {
        throw new HttpError(422, 'Nomor WhatsApp tidak valid', { [`${section}.${key}`]: 'Gunakan format 08xxxxxxxxxx atau 628xxxxxxxxxx' });
      }
    }
  }
  return clean;
}

export async function show(req, res) {
  res.json({ data: await getSettings(req.params.key) });
}

export async function update(req, res) {
  const registry = entry(req.params.key);
  await pool.query(
    'INSERT INTO settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
    [req.params.key, JSON.stringify(sanitize(registry, req.body))]
  );
  res.json({ message: registry.message, data: await getSettings(req.params.key) });
}
