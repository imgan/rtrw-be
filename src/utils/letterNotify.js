// Notifikasi WhatsApp alur surat: ke approver saat gilirannya, ke pemohon saat ada perkembangan.
import { pool } from '../config/db.js';
import { sendWhatsApp } from './whatsapp.js';

async function siteName() {
  const [[row]] = await pool.query("SELECT `value` FROM settings WHERE `key` = 'home'");
  try {
    return JSON.parse(row?.value || '{}').site?.nama || 'Pengurus RT/RW';
  } catch {
    return 'Pengurus RT/RW';
  }
}

const appLink = (path) => (process.env.APP_URL ? `\n\n${process.env.APP_URL.replace(/\/+$/, '')}${path}` : '');

async function letterInfo(letterId) {
  const [[letter]] = await pool.query(
    `SELECT l.id, l.user_id, l.jenis_surat, l.keperluan, l.nomor_surat, l.alasan_tolak,
       COALESCE(l.pemohon_nama, u.nama) AS nama, COALESCE(l.pemohon_nik, u.nik) AS nik, u.no_wa, u.no_kk
     FROM letters l JOIN users u ON u.id = l.user_id WHERE l.id = ?`,
    [letterId]
  );
  if (!letter) return null;
  const [steps] = await pool.query('SELECT urutan, role_id, role_nama, approved_at FROM letter_approvals WHERE letter_id = ? ORDER BY urutan', [letterId]);
  return { ...letter, steps, next: steps.find((s) => !s.approved_at) || null };
}

// Pemohon tanpa nomor WA (mis. anggota keluarga): kirim ke anggota KK yang sama yang punya nomor.
async function applicantPhones(letter) {
  if (letter.no_wa) return [letter.no_wa];
  if (!letter.no_kk) return [];
  const [rows] = await pool.query(
    "SELECT no_wa FROM users WHERE no_kk = ? AND no_wa IS NOT NULL AND keberadaan = 'netap' ORDER BY id LIMIT 1",
    [letter.no_kk]
  );
  return rows.map((r) => r.no_wa);
}

async function approverPhones(roleId) {
  if (!roleId) return [];
  const [rows] = await pool.query(
    "SELECT no_wa FROM users WHERE role_id = ? AND is_active = 1 AND keberadaan = 'netap' AND no_wa IS NOT NULL",
    [roleId]
  );
  return rows.map((r) => r.no_wa);
}

async function notifyNextApprover(letter, site) {
  if (!letter.next) return;
  const phones = await approverPhones(letter.next.role_id);
  if (!phones.length) {
    console.warn(`[whatsapp] tidak ada pengurus ber-role "${letter.next.role_nama}" dengan No. WA untuk surat #${letter.id}`);
    return;
  }
  await sendWhatsApp(phones, [
    `*${site}*`,
    `Ada surat yang menunggu ACC Anda sebagai *${letter.next.role_nama}* (tahap ${letter.next.urutan} dari ${letter.steps.length}).`,
    '',
    `Jenis: ${letter.jenis_surat}`,
    `Pemohon: ${letter.nama}`,
    `NIK: ${letter.nik || '-'}`,
    `Keperluan: ${letter.keperluan}`,
    letter.nomor_surat ? `Nomor: ${letter.nomor_surat}` : null,
  ].filter((l) => l !== null).join('\n') + appLink('/cms/surat'));
}

async function notifyApplicant(letter, site, lines) {
  const phones = await applicantPhones(letter);
  if (!phones.length) return;
  await sendWhatsApp(phones, [`*${site}*`, `Yth. ${letter.nama},`, '', ...lines].join('\n') + appLink('/cms/surat-saya'));
}

const handlers = {
  async diajukan(letter, site) {
    await notifyNextApprover(letter, site);
  },
  async acc(letter, site) {
    const done = letter.steps.filter((s) => s.approved_at);
    const last = done.at(-1);
    if (!letter.next) {
      await notifyApplicant(letter, site, [
        `✅ *${letter.jenis_surat}* Anda sudah *DISETUJUI*.`,
        `Nomor surat: ${letter.nomor_surat}`,
        'Surat dapat dicetak dari menu Surat Saya atau diambil di sekretariat.',
      ]);
      return;
    }
    await Promise.all([
      notifyApplicant(letter, site, [
        `*${letter.jenis_surat}* Anda sudah di-ACC *${last.role_nama}* (${done.length} dari ${letter.steps.length} tahap).`,
        `Tahap berikutnya: ${letter.next.role_nama}.`,
      ]),
      notifyNextApprover(letter, site),
    ]);
  },
  async ditolak(letter, site) {
    await notifyApplicant(letter, site, [
      `❌ Permohonan *${letter.jenis_surat}* Anda *DITOLAK*.`,
      `Alasan: ${letter.alasan_tolak || '-'}`,
      'Silakan perbaiki lalu ajukan kembali, atau hubungi pengurus.',
    ]);
  },
};

/** Jalankan di latar belakang setelah respons; error hanya dicatat di log. */
export function notifyLetter(event, letterId) {
  (async () => {
    const letter = await letterInfo(letterId);
    if (letter) await handlers[event](letter, await siteName());
  })().catch((err) => console.error(`[whatsapp] notifikasi surat #${letterId} gagal: ${err.message}`));
}
