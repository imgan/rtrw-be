import { pool } from '../config/db.js';
import { hasPermission, parsePermissions } from '../config/permissions.js';
import { HttpError } from '../utils/httpError.js';

/** Jenis surat beserta alur ACC berurutannya. */
export async function loadLetterTypes({ id, activeOnly = false } = {}) {
  const where = [];
  const params = [];
  if (id) {
    where.push('t.id = ?');
    params.push(id);
  }
  if (activeOnly) where.push('t.is_active = 1');
  const [types] = await pool.query(
    `SELECT t.*, (SELECT COUNT(*) FROM letters l WHERE l.letter_type_id = t.id) AS jumlah_surat
     FROM letter_types t ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.nama`,
    params
  );
  if (!types.length) return [];
  const [steps] = await pool.query(
    `SELECT a.letter_type_id, a.urutan, a.role_id, r.nama AS role_nama, r.slug AS role_slug
     FROM letter_type_approvers a JOIN roles r ON r.id = a.role_id
     WHERE a.letter_type_id IN (?) ORDER BY a.urutan`,
    [types.map((t) => t.id)]
  );
  return types.map((t) => ({
    ...t,
    wajib_data_pemohon: Boolean(t.wajib_data_pemohon),
    is_active: Boolean(t.is_active),
    jumlah_surat: Number(t.jumlah_surat),
    approvers: steps.filter((s) => s.letter_type_id === t.id).map(({ letter_type_id, ...s }) => s),
  }));
}

export async function findLetterType(id) {
  const [type] = await loadLetterTypes({ id });
  if (!type) throw new HttpError(404, 'Jenis surat tidak ditemukan');
  return type;
}

/** Role yang boleh dipilih sebagai approver: memiliki hak ACC surat (atau akses penuh). */
async function approverRoles() {
  const [rows] = await pool.query('SELECT id, nama, slug, permissions FROM roles ORDER BY nama');
  return rows
    .filter((r) => hasPermission(parsePermissions(r.permissions), 'letters.acc'))
    .map(({ permissions, ...r }) => r);
}

async function cleanApprovers(list) {
  const ids = (Array.isArray(list) ? list : []).map(Number);
  if (!ids.length) throw new HttpError(422, 'Tambahkan minimal satu approver', { approvers: 'Tambahkan minimal satu approver' });
  if (new Set(ids).size !== ids.length) {
    throw new HttpError(422, 'Satu role hanya boleh muncul sekali di alur ACC', { approvers: 'Role approver tidak boleh ganda' });
  }
  const allowed = new Set((await approverRoles()).map((r) => r.id));
  if (ids.some((id) => !allowed.has(id))) {
    throw new HttpError(422, 'Role approver harus memiliki hak "ACC surat"', { approvers: 'Role approver harus memiliki hak "ACC surat"' });
  }
  return ids;
}

function pick(body) {
  const data = {};
  if (body.nama !== undefined) data.nama = String(body.nama).trim();
  if (body.deskripsi !== undefined) data.deskripsi = body.deskripsi || null;
  if (body.wajib_data_pemohon !== undefined) data.wajib_data_pemohon = body.wajib_data_pemohon ? 1 : 0;
  if (body.is_active !== undefined) data.is_active = body.is_active ? 1 : 0;
  return data;
}

async function saveApprovers(conn, typeId, roleIds) {
  await conn.query('DELETE FROM letter_type_approvers WHERE letter_type_id = ?', [typeId]);
  await conn.query('INSERT INTO letter_type_approvers (letter_type_id, urutan, role_id) VALUES ?', [
    roleIds.map((roleId, i) => [typeId, i + 1, roleId]),
  ]);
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
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(422, 'Nama jenis surat sudah dipakai', { nama: 'Nama jenis surat sudah dipakai' });
    throw err;
  } finally {
    conn.release();
  }
}

export const letterTypes = {
  // Untuk form pengajuan: semua pengguna yang masuk.
  options: async (_req, res) => res.json({ data: await loadLetterTypes({ activeOnly: true }) }),
  list: async (_req, res) => res.json({ data: await loadLetterTypes() }),
  roles: async (_req, res) => res.json({ data: await approverRoles() }),

  async create(req, res) {
    const roleIds = await cleanApprovers(req.body.approvers);
    const id = await inTransaction(async (conn) => {
      const [result] = await conn.query('INSERT INTO letter_types SET ?', [pick(req.body)]);
      await saveApprovers(conn, result.insertId, roleIds);
      return result.insertId;
    });
    res.status(201).json({ message: 'Jenis surat berhasil ditambahkan', data: await findLetterType(id) });
  },

  // Surat yang sudah diajukan tetap memakai alur saat diajukan; perubahan berlaku untuk pengajuan berikutnya.
  async update(req, res) {
    const type = await findLetterType(req.params.id);
    const roleIds = req.body.approvers !== undefined ? await cleanApprovers(req.body.approvers) : null;
    await inTransaction(async (conn) => {
      const data = pick(req.body);
      if (Object.keys(data).length) await conn.query('UPDATE letter_types SET ? WHERE id = ?', [data, type.id]);
      if (roleIds) await saveApprovers(conn, type.id, roleIds);
      if (data.nama && data.nama !== type.nama) {
        // Nama di surat yang belum disetujui ikut berubah; surat yang sudah terbit tetap.
        await conn.query("UPDATE letters SET jenis_surat = ? WHERE letter_type_id = ? AND status IN ('diajukan', 'diproses')", [data.nama, type.id]);
      }
    });
    res.json({ message: 'Jenis surat berhasil diperbarui', data: await findLetterType(type.id) });
  },

  async remove(req, res) {
    const type = await findLetterType(req.params.id);
    if (type.jumlah_surat > 0) {
      throw new HttpError(422, `Jenis surat sudah dipakai ${type.jumlah_surat} surat. Nonaktifkan saja agar tidak bisa dipilih lagi`);
    }
    await pool.query('DELETE FROM letter_types WHERE id = ?', [type.id]);
    res.json({ message: 'Jenis surat berhasil dihapus' });
  },
};
