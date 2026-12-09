import { randomInt } from 'node:crypto';
import { pool } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';

const MAX_BULAN = 24;
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** 'YYYY-MM' awal & akhir → tanggal mulai (tgl 1) dan selesai (akhir bulan). */
function periodRange(bulanMulai, bulanSelesai) {
  const [y1, m1] = bulanMulai.split('-').map(Number);
  const [y2, m2] = bulanSelesai.split('-').map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) + 1;
  if (months < 1) throw new HttpError(422, 'Bulan selesai tidak boleh sebelum bulan mulai', { bulan_selesai: 'Tidak boleh sebelum bulan mulai' });
  if (months > MAX_BULAN) throw new HttpError(422, `Periode maksimal ${MAX_BULAN} bulan`, { bulan_selesai: `Maksimal ${MAX_BULAN} bulan` });
  return {
    tanggal_mulai: isoDate(new Date(Date.UTC(y1, m1 - 1, 1))),
    tanggal_selesai: isoDate(new Date(Date.UTC(y2, m2, 0))),
  };
}

/** Semua hari Sabtu (malam Minggu) di antara dua tanggal. */
export function saturdays(mulai, selesai) {
  const end = new Date(`${selesai}T00:00:00Z`);
  const d = new Date(`${mulai}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7));
  const list = [];
  for (; d <= end; d.setUTCDate(d.getUTCDate() + 7)) list.push(isoDate(d));
  return list;
}

/**
 * Bagi peserta berurutan, N orang per malam. Dalam satu jadwal tiap warga hanya jaga sekali;
 * bila peserta habis, malam berikutnya dibiarkan kosong.
 */
export function rotate(nights, participantIds, perNight) {
  return nights.map((tanggal, i) => ({ tanggal, petugas: participantIds.slice(i * perNight, (i + 1) * perNight) }));
}

async function assertWarga(ids) {
  const unique = [...new Set(ids.map(Number))];
  if (!unique.length) throw new HttpError(422, 'Pilih minimal satu peserta', { peserta: 'Pilih minimal satu peserta' });
  const [rows] = await pool.query("SELECT id FROM users WHERE id IN (?) AND keberadaan = 'netap'", [unique]);
  if (rows.length !== unique.length) throw new HttpError(422, 'Ada peserta yang tidak ditemukan atau sudah tidak netap', { peserta: 'Peserta tidak valid' });
  return unique;
}

async function findSchedule(id) {
  const [[row]] = await pool.query('SELECT * FROM ronda_schedules WHERE id = ?', [id]);
  if (!row) throw new HttpError(404, 'Jadwal ronda tidak ditemukan');
  return row;
}

async function detailOf(id) {
  const schedule = await findSchedule(id);
  const [participants] = await pool.query(
    `SELECT u.id, u.nama, u.blok, u.no_rumah, u.no_wa, p.urutan
     FROM ronda_participants p JOIN users u ON u.id = p.user_id
     WHERE p.schedule_id = ? ORDER BY p.urutan`,
    [id]
  );
  const [assignments] = await pool.query(
    `SELECT a.tanggal, u.id, u.nama, u.blok, u.no_rumah, u.no_wa
     FROM ronda_assignments a JOIN users u ON u.id = a.user_id
     WHERE a.schedule_id = ? ORDER BY a.tanggal, u.blok, u.no_rumah + 0, u.nama`,
    [id]
  );
  const nights = saturdays(schedule.tanggal_mulai, schedule.tanggal_selesai).map((tanggal) => ({
    tanggal,
    petugas: assignments.filter((a) => a.tanggal === tanggal).map(({ tanggal: _t, ...u }) => u),
  }));
  const jumlah = (userId) => assignments.filter((a) => a.id === userId).length;
  return { ...schedule, participants: participants.map((p) => ({ ...p, jumlah_jaga: jumlah(p.id) })), nights };
}

async function inTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function generate(conn, scheduleId, { tanggal_mulai, tanggal_selesai, orang_per_malam }, pesertaIds) {
  await conn.query('DELETE FROM ronda_participants WHERE schedule_id = ?', [scheduleId]);
  await conn.query('DELETE FROM ronda_assignments WHERE schedule_id = ?', [scheduleId]);
  await conn.query('INSERT INTO ronda_participants (schedule_id, user_id, urutan) VALUES ?', [
    pesertaIds.map((userId, i) => [scheduleId, userId, i + 1]),
  ]);
  const rows = rotate(saturdays(tanggal_mulai, tanggal_selesai), pesertaIds, orang_per_malam)
    .flatMap(({ tanggal, petugas }) => petugas.map((userId) => [scheduleId, tanggal, userId]));
  if (rows.length) await conn.query('INSERT INTO ronda_assignments (schedule_id, tanggal, user_id) VALUES ?', [rows]);
}

export const ronda = {
  async list(_req, res) {
    const [rows] = await pool.query(
      `SELECT s.*,
         (SELECT COUNT(*) FROM ronda_participants p WHERE p.schedule_id = s.id) AS jumlah_peserta
       FROM ronda_schedules s ORDER BY s.tanggal_mulai DESC, s.id DESC`
    );
    res.json({
      data: rows.map((s) => ({
        ...s,
        jumlah_peserta: Number(s.jumlah_peserta),
        jumlah_malam: saturdays(s.tanggal_mulai, s.tanggal_selesai).length,
      })),
    });
  },

  // Warga netap sebagai calon peserta; urut blok & nomor rumah agar tetangga jaga bersama.
  async candidates(_req, res) {
    const [rows] = await pool.query(
      `SELECT id, nama, nik, jenis_kelamin, tanggal_lahir, status_keluarga, blok, no_rumah, no_wa
       FROM users WHERE keberadaan = 'netap' AND is_active = 1
       ORDER BY blok, no_rumah + 0, no_rumah, nama`
    );
    res.json({ data: rows });
  },

  detail: async (req, res) => res.json({ data: await detailOf(req.params.id) }),

  async create(req, res) {
    const period = periodRange(req.body.bulan_mulai, req.body.bulan_selesai);
    const peserta = await assertWarga(req.body.peserta);
    const data = { nama: req.body.nama.trim(), ...period, orang_per_malam: req.body.orang_per_malam, catatan: req.body.catatan || null };
    const id = await inTransaction(async (conn) => {
      const [result] = await conn.query('INSERT INTO ronda_schedules SET ?', [data]);
      await generate(conn, result.insertId, data, peserta);
      return result.insertId;
    });
    res.status(201).json({ message: 'Jadwal ronda berhasil dibuat', data: await detailOf(id) });
  },

  // Mengubah periode, jumlah per malam, atau peserta menyusun ulang seluruh giliran (ubahan manual per malam hilang).
  async update(req, res) {
    const schedule = await findSchedule(req.params.id);
    const data = {};
    if (req.body.nama) data.nama = req.body.nama.trim();
    if (req.body.catatan !== undefined) data.catatan = req.body.catatan || null;
    const regenerate = req.body.bulan_mulai || req.body.peserta || req.body.orang_per_malam;
    if (req.body.bulan_mulai || req.body.bulan_selesai) {
      Object.assign(data, periodRange(
        req.body.bulan_mulai || schedule.tanggal_mulai.slice(0, 7),
        req.body.bulan_selesai || schedule.tanggal_selesai.slice(0, 7)
      ));
    }
    if (req.body.orang_per_malam) data.orang_per_malam = req.body.orang_per_malam;

    await inTransaction(async (conn) => {
      if (Object.keys(data).length) await conn.query('UPDATE ronda_schedules SET ? WHERE id = ?', [data, schedule.id]);
      if (regenerate || req.body.bulan_selesai) {
        const [current] = await conn.query('SELECT user_id FROM ronda_participants WHERE schedule_id = ? ORDER BY urutan', [schedule.id]);
        const peserta = req.body.peserta ? await assertWarga(req.body.peserta) : current.map((p) => p.user_id);
        await generate(conn, schedule.id, { ...schedule, ...data }, peserta);
      }
    });
    res.json({ message: 'Jadwal ronda berhasil diperbarui', data: await detailOf(schedule.id) });
  },

  // Ganti petugas satu malam (mis. tukar jaga atau berhalangan); warga yang sudah dapat giliran di malam lain ditolak.
  async setNight(req, res) {
    const schedule = await findSchedule(req.params.id);
    const { tanggal } = req.params;
    if (!saturdays(schedule.tanggal_mulai, schedule.tanggal_selesai).includes(tanggal)) {
      throw new HttpError(422, 'Tanggal bukan malam Minggu (Sabtu) di periode jadwal ini');
    }
    const ids = req.body.petugas?.length ? await assertWarga(req.body.petugas) : [];
    if (ids.length) {
      const [taken] = await pool.query(
        `SELECT u.nama, a.tanggal FROM ronda_assignments a JOIN users u ON u.id = a.user_id
         WHERE a.schedule_id = ? AND a.tanggal <> ? AND a.user_id IN (?) ORDER BY a.tanggal`,
        [schedule.id, tanggal, ids]
      );
      if (taken.length) {
        throw new HttpError(422, `Tiap warga hanya jaga sekali per jadwal. Sudah dapat giliran: ${taken.map((t) => `${t.nama} (${t.tanggal})`).join(', ')}`);
      }
    }
    await inTransaction(async (conn) => {
      await conn.query('DELETE FROM ronda_assignments WHERE schedule_id = ? AND tanggal = ?', [schedule.id, tanggal]);
      if (ids.length) {
        await conn.query('INSERT INTO ronda_assignments (schedule_id, tanggal, user_id) VALUES ?', [ids.map((id) => [schedule.id, tanggal, id])]);
      }
    });
    res.json({ message: 'Petugas ronda berhasil diperbarui', data: await detailOf(schedule.id) });
  },

  // Acak urutan peserta lalu susun ulang giliran (ubahan manual per malam hilang).
  async shuffle(req, res) {
    const schedule = await findSchedule(req.params.id);
    const [rows] = await pool.query('SELECT user_id FROM ronda_participants WHERE schedule_id = ?', [schedule.id]);
    const ids = rows.map((r) => r.user_id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    await inTransaction((conn) => generate(conn, schedule.id, schedule, ids));
    res.json({ message: 'Peserta berhasil diacak', data: await detailOf(schedule.id) });
  },

  async remove(req, res) {
    const schedule = await findSchedule(req.params.id);
    await pool.query('DELETE FROM ronda_schedules WHERE id = ?', [schedule.id]);
    res.json({ message: 'Jadwal ronda berhasil dihapus' });
  },
};
