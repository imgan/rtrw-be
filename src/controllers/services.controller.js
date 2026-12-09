import { pool } from '../config/db.js';
import { hasPermission } from '../config/permissions.js';
import { crudController } from '../utils/crud.js';
import { HttpError } from '../utils/httpError.js';
import { findLetterType } from './letterTypes.controller.js';
import { notifyLetter } from '../utils/letterNotify.js';

const pageParams = (query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
  return { page, limit, offset: (page - 1) * limit };
};
const metaOf = ({ page, limit }, total) => ({ page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) });
const whereSql = (where) => (where.length ? `WHERE ${where.join(' AND ')}` : '');

/* ---------- Pembangunan lingkungan ---------- */
const projectBase = crudController({
  table: 'projects',
  label: 'Data pembangunan',
  fields: ['nama_kegiatan', 'no_sk', 'tgl_sk', 'tgl_mulai', 'tgl_selesai', 'nilai', 'asal_projek', 'volume'],
  searchable: ['nama_kegiatan', 'no_sk', 'asal_projek'],
  orderBy: 'tgl_mulai DESC, id DESC',
});
export const projects = projectBase;

/* ---------- Pilihan warga untuk form pembayaran & surat ---------- */
export async function wargaOptions(req, res) {
  const like = `%${req.query.search || ''}%`;
  const [rows] = await pool.query(
    `SELECT id, nama, nik, no_kk, tanggal_lahir, alamat, blok, no_rumah FROM users
     WHERE keberadaan = 'netap' AND (nama LIKE ? OR nik LIKE ? OR no_kk LIKE ?)
     ORDER BY nama LIMIT 20`,
    [like, like, like]
  );
  res.json({ data: rows });
}

/* ---------- Pembayaran warga ---------- */
const PAYMENT_SELECT = `
  SELECT p.*, u.nama, u.nik, u.no_kk, u.blok, u.no_rumah
  FROM payments p JOIN users u ON u.id = p.user_id`;
const PAYMENT_FIELDS = ['user_id', 'tanggal', 'keterangan', 'nominal', 'bulan', 'tahun'];
const toPayment = (row) => ({ ...row, nominal: Number(row.nominal) });

function pickPayment(body) {
  const data = {};
  for (const key of PAYMENT_FIELDS) if (body[key] !== undefined) data[key] = body[key];
  return data;
}

async function findPayment(id) {
  const [rows] = await pool.query(`${PAYMENT_SELECT} WHERE p.id = ?`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Data pembayaran tidak ditemukan');
  return toPayment(rows[0]);
}

async function assertUserExists(id) {
  const [rows] = await pool.query('SELECT id FROM users WHERE id = ?', [id]);
  if (!rows[0]) throw new HttpError(422, 'Warga tidak ditemukan', { user_id: 'Warga tidak ditemukan' });
}

async function listPayments(query, forUserId) {
  const paging = pageParams(query);
  const where = [];
  const params = [];
  if (forUserId) {
    where.push('p.user_id = ?');
    params.push(forUserId);
  }
  if (query.search) {
    where.push('(u.nama LIKE ? OR u.nik LIKE ? OR u.no_kk LIKE ? OR p.keterangan LIKE ?)');
    params.push(...Array(4).fill(`%${query.search}%`));
  }
  if (query.bulan) {
    where.push('p.bulan = ?');
    params.push(query.bulan);
  }
  if (query.tahun) {
    where.push('p.tahun = ?');
    params.push(query.tahun);
  }
  const sql = whereSql(where);
  const from = 'FROM payments p JOIN users u ON u.id = p.user_id';
  const [[{ total, jumlah }]] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(p.nominal), 0) AS jumlah ${from} ${sql}`,
    params
  );
  const [rows] = await pool.query(`${PAYMENT_SELECT} ${sql} ORDER BY p.tanggal DESC, p.id DESC LIMIT ? OFFSET ?`, [
    ...params, paging.limit, paging.offset,
  ]);
  return { data: rows.map(toPayment), meta: { ...metaOf(paging, total), jumlah: Number(jumlah) } };
}

export const payments = {
  list: async (req, res) => res.json(await listPayments(req.query)),
  mine: async (req, res) => res.json(await listPayments(req.query, req.user.sub)),
  detail: async (req, res) => res.json({ data: await findPayment(req.params.id) }),
  async create(req, res) {
    const data = pickPayment(req.body);
    await assertUserExists(data.user_id);
    const [result] = await pool.query('INSERT INTO payments SET ?', [data]);
    res.status(201).json({ message: 'Pembayaran berhasil dicatat', data: await findPayment(result.insertId) });
  },
  async update(req, res) {
    await findPayment(req.params.id);
    const data = pickPayment(req.body);
    if (data.user_id) await assertUserExists(data.user_id);
    if (Object.keys(data).length) await pool.query('UPDATE payments SET ? WHERE id = ?', [data, req.params.id]);
    res.json({ message: 'Pembayaran berhasil diperbarui', data: await findPayment(req.params.id) });
  },
  async remove(req, res) {
    await findPayment(req.params.id);
    await pool.query('DELETE FROM payments WHERE id = ?', [req.params.id]);
    res.json({ message: 'Pembayaran berhasil dihapus' });
  },
};

/* ---------- Surat keterangan ---------- */
// Data pemohon diambil dari isian saat pengajuan; surat lama tanpa isian memakai data akun warga.
const LETTER_SELECT = `
  SELECT l.*, u.alamat, u.blok, u.no_rumah, u.jenis_kelamin,
    COALESCE(l.pemohon_nama, u.nama) AS nama, COALESCE(l.pemohon_nik, u.nik) AS nik,
    COALESCE(l.pemohon_no_kk, u.no_kk) AS no_kk, COALESCE(l.pemohon_tanggal_lahir, u.tanggal_lahir) AS tanggal_lahir
  FROM letters l
  JOIN users u ON u.id = l.user_id`;
const LETTER_FROM = 'FROM letters l JOIN users u ON u.id = l.user_id';

const PEMOHON_FIELDS = ['pemohon_nama', 'pemohon_nik', 'pemohon_no_kk', 'pemohon_tanggal_lahir', 'pemohon_alamat'];
const PEMOHON_LABELS = {
  pemohon_nama: 'Nama', pemohon_nik: 'NIK', pemohon_no_kk: 'No. KK', pemohon_tanggal_lahir: 'Tanggal lahir', pemohon_alamat: 'Alamat',
};
const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const LETTER_STAFF = ['letters.manage', 'letters.acc'];

const todayWib = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const isLetterStaff = (user) => LETTER_STAFF.some((k) => hasPermission(user.permissions, k));
const isAdmin = (user) => user.permissions.includes('*');

/** Tempelkan alur ACC (urut) ke setiap surat. */
async function withApprovals(rows) {
  if (!rows.length) return rows;
  const [steps] = await pool.query(
    `SELECT a.letter_id, a.urutan, a.role_id, a.role_nama, r.slug AS role_slug, a.approved_by, a.approved_at,
       u.nama AS approved_by_nama
     FROM letter_approvals a
     LEFT JOIN roles r ON r.id = a.role_id
     LEFT JOIN users u ON u.id = a.approved_by
     WHERE a.letter_id IN (?) ORDER BY a.urutan`,
    [rows.map((r) => r.id)]
  );
  return rows.map((row) => {
    const approvals = steps.filter((s) => s.letter_id === row.id).map(({ letter_id, ...s }) => s);
    const pending = ['diajukan', 'diproses'].includes(row.status);
    return {
      ...row,
      approvals,
      next_step: pending ? approvals.find((s) => !s.approved_at) || null : null,
      disetujui_at: row.status === 'disetujui' ? approvals.at(-1)?.approved_at || null : null,
    };
  });
}

async function findLetter(id) {
  const [rows] = await pool.query(`${LETTER_SELECT} WHERE l.id = ?`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Surat tidak ditemukan');
  return (await withApprovals(rows))[0];
}

async function listLetters(query, forUserId) {
  const paging = pageParams(query);
  const where = [];
  const params = [];
  if (forUserId) {
    where.push('l.user_id = ?');
    params.push(forUserId);
  }
  if (query.search) {
    where.push('(u.nama LIKE ? OR u.nik LIKE ? OR l.pemohon_nama LIKE ? OR l.pemohon_nik LIKE ? OR l.nomor_surat LIKE ? OR l.jenis_surat LIKE ? OR l.keperluan LIKE ?)');
    params.push(...Array(7).fill(`%${query.search}%`));
  }
  if (query.status) {
    where.push('l.status = ?');
    params.push(query.status);
  }
  const sql = whereSql(where);
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${LETTER_FROM} ${sql}`, params);
  const [rows] = await pool.query(`${LETTER_SELECT} ${sql} ORDER BY l.tanggal_pengajuan DESC, l.id DESC LIMIT ? OFFSET ?`, [
    ...params, paging.limit, paging.offset,
  ]);
  return { data: await withApprovals(rows), meta: metaOf(paging, total) };
}

async function activeLetterType(id) {
  const type = id ? await findLetterType(id).catch(() => null) : null;
  if (!type || !type.is_active) throw new HttpError(422, 'Pilih jenis surat', { letter_type_id: 'Pilih jenis surat' });
  if (!type.approvers.length) {
    throw new HttpError(422, 'Jenis surat ini belum memiliki alur ACC, hubungi pengurus', { letter_type_id: 'Alur ACC belum diatur' });
  }
  return type;
}

/** Data pemohon dari form; wajib lengkap bila jenis suratnya mengharuskan. */
function pemohonData(body, type) {
  const data = {};
  for (const key of PEMOHON_FIELDS) {
    const value = typeof body[key] === 'string' ? body[key].trim() : body[key];
    data[key] = value || null;
  }
  if (type.wajib_data_pemohon) {
    const missing = PEMOHON_FIELDS.filter((key) => !data[key]);
    if (missing.length) {
      throw new HttpError(
        422,
        `Data pemohon wajib diisi: ${missing.map((k) => PEMOHON_LABELS[k]).join(', ')}`,
        Object.fromEntries(missing.map((k) => [k, `${PEMOHON_LABELS[k]} wajib diisi`]))
      );
    }
  }
  return data;
}

async function withConnection(work) {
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

// Alur ACC disalin ke surat saat diajukan, jadi perubahan alur kemudian tidak memengaruhi surat ini.
async function copyApprovals(conn, letterId, type) {
  await conn.query('DELETE FROM letter_approvals WHERE letter_id = ?', [letterId]);
  await conn.query('INSERT INTO letter_approvals (letter_id, urutan, role_id, role_nama) VALUES ?', [
    type.approvers.map((s) => [letterId, s.urutan, s.role_id, s.role_nama]),
  ]);
}

// Nomor diberikan pada ACC pertama. Baca terkunci (FOR UPDATE) agar dua ACC bersamaan tidak memakai nomor yang sama.
async function assignNomor(conn, letterId) {
  const [tahun, bulan] = todayWib().split('-').map(Number);
  for (let attempt = 0; attempt < 5; attempt++) {
    const [[{ urut }]] = await conn.query(
      'SELECT COALESCE(MAX(nomor_urut), 0) + 1 AS urut FROM letters WHERE nomor_tahun = ? FOR UPDATE',
      [tahun]
    );
    const nomor = `${String(urut).padStart(3, '0')}/SK/RT04-RW08/${ROMAN_MONTHS[bulan - 1]}/${tahun}`;
    try {
      await conn.query('UPDATE letters SET nomor_surat = ?, nomor_tahun = ?, nomor_urut = ? WHERE id = ?', [nomor, tahun, urut, letterId]);
      return;
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY' || attempt === 4) throw err;
    }
  }
}

function assertOwnerOrManager(letter, user) {
  if (letter.user_id !== user.sub && !hasPermission(user.permissions, 'letters.manage')) {
    throw new HttpError(403, 'Anda tidak memiliki akses ke surat ini');
  }
}

export const letters = {
  list: async (req, res) => res.json(await listLetters(req.query)),
  mine: async (req, res) => res.json(await listLetters(req.query, req.user.sub)),

  async detail(req, res) {
    const letter = await findLetter(req.params.id);
    if (letter.user_id !== req.user.sub && !isLetterStaff(req.user)) {
      throw new HttpError(403, 'Anda tidak memiliki akses ke surat ini');
    }
    res.json({ data: letter });
  },

  // Warga mengajukan untuk diri sendiri; pengelola surat boleh mengajukan atas nama warga lain.
  async create(req, res) {
    const manage = hasPermission(req.user.permissions, 'letters.manage');
    const userId = manage && req.body.user_id ? req.body.user_id : req.user.sub;
    await assertUserExists(userId);
    const type = await activeLetterType(req.body.letter_type_id);
    const id = await withConnection(async (conn) => {
      const [result] = await conn.query('INSERT INTO letters SET ?', [{
        user_id: userId,
        letter_type_id: type.id,
        // Warga tidak boleh menentukan tanggal pengajuan sendiri (mis. tanggal mundur).
        tanggal_pengajuan: (manage && req.body.tanggal_pengajuan) || todayWib(),
        jenis_surat: type.nama,
        keperluan: req.body.keperluan,
        tanggal_pelaksanaan: req.body.tanggal_pelaksanaan || null,
        ...pemohonData(req.body, type),
      }]);
      await copyApprovals(conn, result.insertId, type);
      return result.insertId;
    });
    notifyLetter('diajukan', id);
    res.status(201).json({ message: 'Permohonan surat berhasil diajukan', data: await findLetter(id) });
  },

  // Hanya bisa diubah sebelum ada ACC, agar isi surat yang sudah diperiksa tidak berubah.
  async update(req, res) {
    const letter = await findLetter(req.params.id);
    assertOwnerOrManager(letter, req.user);
    if (letter.status !== 'diajukan') throw new HttpError(422, 'Surat yang sudah diproses tidak dapat diubah');

    const typeChanged = req.body.letter_type_id && Number(req.body.letter_type_id) !== letter.letter_type_id;
    const type = typeChanged
      ? await activeLetterType(req.body.letter_type_id)
      : letter.letter_type_id ? await findLetterType(letter.letter_type_id) : { wajib_data_pemohon: false };
    const data = { ...pemohonData({ ...letter, ...req.body }, type) };
    if (req.body.keperluan) data.keperluan = req.body.keperluan;
    if (req.body.tanggal_pelaksanaan !== undefined) data.tanggal_pelaksanaan = req.body.tanggal_pelaksanaan || null;
    if (typeChanged) Object.assign(data, { letter_type_id: type.id, jenis_surat: type.nama });

    await withConnection(async (conn) => {
      await conn.query('UPDATE letters SET ? WHERE id = ?', [data, letter.id]);
      if (typeChanged) await copyApprovals(conn, letter.id, type);
    });
    if (typeChanged) notifyLetter('diajukan', letter.id); // alur berganti: beri tahu approver tahap pertama yang baru
    res.json({ message: 'Permohonan surat berhasil diperbarui', data: await findLetter(letter.id) });
  },

  async remove(req, res) {
    const letter = await findLetter(req.params.id);
    assertOwnerOrManager(letter, req.user);
    if (!['diajukan', 'ditolak'].includes(letter.status)) {
      throw new HttpError(422, 'Surat yang sudah mendapat ACC tidak dapat dihapus');
    }
    await pool.query('DELETE FROM letters WHERE id = ?', [letter.id]);
    res.json({ message: 'Permohonan surat berhasil dihapus' });
  },

  // ACC tahap berikutnya; hanya pengguna dengan role tahap tersebut (atau administrator) yang boleh.
  async acc(req, res) {
    const step = await withConnection(async (conn) => {
      const [[letter]] = await conn.query('SELECT id, status, nomor_surat FROM letters WHERE id = ? FOR UPDATE', [req.params.id]);
      if (!letter) throw new HttpError(404, 'Surat tidak ditemukan');
      if (!['diajukan', 'diproses'].includes(letter.status)) throw new HttpError(422, 'Surat sudah tidak dapat diproses');

      const [steps] = await conn.query('SELECT * FROM letter_approvals WHERE letter_id = ? ORDER BY urutan', [letter.id]);
      const next = steps.find((s) => !s.approved_at);
      if (!next) throw new HttpError(422, 'Semua tahap ACC surat ini sudah selesai');
      if (!isAdmin(req.user) && next.role_id !== req.user.role_id) {
        throw new HttpError(403, `Tahap ACC saat ini adalah ${next.role_nama}, bukan role Anda`);
      }

      await conn.query('UPDATE letter_approvals SET approved_by = ?, approved_at = NOW() WHERE id = ?', [req.user.sub, next.id]);
      if (!letter.nomor_surat) await assignNomor(conn, letter.id);
      const last = next.urutan === steps.at(-1).urutan;
      await conn.query('UPDATE letters SET status = ? WHERE id = ?', [last ? 'disetujui' : 'diproses', letter.id]);
      return next;
    });
    notifyLetter('acc', Number(req.params.id));
    res.json({ message: `ACC ${step.role_nama} berhasil`, data: await findLetter(req.params.id) });
  },

  async reject(req, res) {
    const [result] = await pool.query(
      `UPDATE letters SET status = 'ditolak', alasan_tolak = ? WHERE id = ? AND status IN ('diajukan', 'diproses')`,
      [req.body.alasan, req.params.id]
    );
    if (result.affectedRows !== 1) throw new HttpError(422, 'Surat ini sudah tidak dapat ditolak');
    notifyLetter('ditolak', Number(req.params.id));
    res.json({ message: 'Permohonan surat ditolak', data: await findLetter(req.params.id) });
  },
};

export { LETTER_STAFF };
