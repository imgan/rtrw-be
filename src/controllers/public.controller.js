import { pool } from '../config/db.js';
import { parseArray } from '../utils/crud.js';
import { getHomeSettings } from './settings.controller.js';
import { getCashSummary, getRecentCash } from './cash.controller.js';

const withPhotos = (rows) => rows.map((row) => ({ ...row, fotos: parseArray(row.fotos) }));

/** Petugas ronda malam Minggu terdekat (hari ini bila Sabtu). Hanya nama yang dibuka ke publik. */
async function getRondaPiket() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7));
  const tanggal = d.toISOString().slice(0, 10);
  const [petugas] = await pool.query(
    `SELECT DISTINCT u.nama FROM ronda_assignments a
     JOIN ronda_schedules s ON s.id = a.schedule_id
     JOIN users u ON u.id = a.user_id
     WHERE a.tanggal = ? AND ? BETWEEN s.tanggal_mulai AND s.tanggal_selesai
     ORDER BY u.nama`,
    [tanggal, tanggal]
  );
  return { tanggal, malam_ini: tanggal === today, petugas: petugas.map((p) => p.nama) };
}

export async function home(_req, res) {
  const [settings, kas, mutasi, ronda, [announcements], [contacts], [activities], [facilities], [sliders]] = await Promise.all([
    getHomeSettings(),
    getCashSummary(),
    getRecentCash(5),
    getRondaPiket(),
    pool.query(
      'SELECT id, kategori, warna, judul, isi, tanggal, penanggung_jawab FROM announcements WHERE is_published = 1 ORDER BY tanggal DESC, id DESC LIMIT 3'
    ),
    pool.query(
      'SELECT id, nama, keterangan, telepon, aksi, tone FROM contacts WHERE is_active = 1 ORDER BY urutan ASC, id ASC'
    ),
    pool.query(
      'SELECT id, judul, kategori, deskripsi, tanggal, waktu, lokasi, penanggung_jawab, fotos FROM activities WHERE is_published = 1 ORDER BY tanggal DESC, id DESC LIMIT 6'
    ),
    pool.query(
      'SELECT id, nama, kategori, deskripsi, lokasi, kondisi, jam_operasional, penanggung_jawab, fotos FROM facilities WHERE is_active = 1 ORDER BY urutan ASC, id ASC'
    ),
    pool.query(
      'SELECT id, judul, keterangan, gambar, tautan, teks_tombol FROM sliders WHERE is_active = 1 ORDER BY urutan ASC, id ASC'
    ),
  ]);

  res.json({
    data: {
      settings,
      kas: { ...kas, mutasi },
      ronda,
      announcements,
      contacts,
      activities: withPhotos(activities),
      facilities: withPhotos(facilities),
      sliders,
    },
  });
}
