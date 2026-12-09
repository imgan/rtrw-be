import { Router } from 'express';
import { body, param } from 'express-validator';
import { LETTER_STAFF, letters, payments, projects, wargaOptions } from '../controllers/services.controller.js';
import { letterTypes } from '../controllers/letterTypes.controller.js';
import { ronda } from '../controllers/ronda.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

const idParam = param('id').isInt({ min: 1 }).withMessage('ID tidak valid');
const field = (required) => (name) => (required ? body(name) : body(name).optional());
const optionalDate = (name) => body(name).optional({ values: 'falsy' }).isISO8601().withMessage('Tanggal tidak valid');

router.get('/warga-options', authorize('payments.manage', 'letters.manage'), wargaOptions);

/* Pembangunan lingkungan */
const canProjects = authorize('projects.manage');
const projectRules = (required) => [
  field(required)('nama_kegiatan').trim().isLength({ min: 3, max: 160 }).withMessage('Nama kegiatan minimal 3 karakter'),
  optionalDate('tgl_sk'),
  optionalDate('tgl_mulai'),
  optionalDate('tgl_selesai'),
  body('tgl_selesai')
    .optional({ values: 'falsy' })
    .custom((value, { req }) => !req.body.tgl_mulai || value >= req.body.tgl_mulai)
    .withMessage('Tanggal akhir tidak boleh sebelum tanggal awal'),
  field(required)('nilai').isInt({ min: 0 }).withMessage('Nilai projek harus berupa angka').toInt(),
  body('no_sk').optional({ values: 'falsy' }).isLength({ max: 60 }),
  body('asal_projek').optional({ values: 'falsy' }).isLength({ max: 120 }),
  body('volume').optional({ values: 'falsy' }).isLength({ max: 60 }),
];
router.get('/projects', canProjects, projects.list);
router.get('/projects/:id', canProjects, idParam, validate, projects.detail);
router.post('/projects', canProjects, projectRules(true), validate, projects.create);
router.put('/projects/:id', canProjects, idParam, projectRules(false), validate, projects.update);
router.delete('/projects/:id', canProjects, idParam, validate, projects.remove);

/* Pembayaran warga */
const canPayments = authorize('payments.manage');
const paymentRules = (required) => {
  const f = field(required);
  return [
    f('user_id').isInt({ min: 1 }).withMessage('Pilih warga').toInt(),
    f('tanggal').isISO8601().withMessage('Tanggal tidak valid'),
    f('keterangan').trim().isLength({ min: 3, max: 200 }).withMessage('Keterangan minimal 3 karakter'),
    f('nominal').isInt({ min: 1 }).withMessage('Nominal harus lebih dari 0').toInt(),
    f('bulan').isInt({ min: 1, max: 12 }).withMessage('Bulan tidak valid').toInt(),
    f('tahun').isInt({ min: 2000, max: 2100 }).withMessage('Tahun tidak valid').toInt(),
  ];
};
router.get('/payments/mine', payments.mine);
router.get('/payments', canPayments, payments.list);
router.get('/payments/:id', canPayments, idParam, validate, payments.detail);
router.post('/payments', canPayments, paymentRules(true), validate, payments.create);
router.put('/payments/:id', canPayments, idParam, paymentRules(false), validate, payments.update);
router.delete('/payments/:id', canPayments, idParam, validate, payments.remove);

/* Jadwal ronda */
const canRonda = authorize('ronda.manage');
const monthRule = (name) => body(name).matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('Bulan tidak valid');
const rondaRules = (required) => {
  const f = field(required);
  return [
    f('nama').trim().isLength({ min: 3, max: 120 }).withMessage('Nama jadwal minimal 3 karakter'),
    required ? monthRule('bulan_mulai') : monthRule('bulan_mulai').optional(),
    required ? monthRule('bulan_selesai') : monthRule('bulan_selesai').optional(),
    f('orang_per_malam').isInt({ min: 1, max: 20 }).withMessage('Jumlah orang per malam 1–20').toInt(),
    f('peserta').isArray({ min: 1 }).withMessage('Pilih minimal satu peserta'),
    body('catatan').optional({ values: 'null' }).isLength({ max: 255 }),
  ];
};
router.get('/ronda', canRonda, ronda.list);
router.get('/ronda/candidates', canRonda, ronda.candidates);
router.get('/ronda/:id', canRonda, idParam, validate, ronda.detail);
router.post('/ronda', canRonda, rondaRules(true), validate, ronda.create);
router.put('/ronda/:id', canRonda, idParam, rondaRules(false), validate, ronda.update);
router.put(
  '/ronda/:id/malam/:tanggal',
  canRonda,
  idParam,
  param('tanggal').isISO8601().withMessage('Tanggal tidak valid'),
  body('petugas').isArray().withMessage('Petugas harus berupa daftar'),
  validate,
  ronda.setNight
);
router.post('/ronda/:id/acak', canRonda, idParam, validate, ronda.shuffle);
router.delete('/ronda/:id', canRonda, idParam, validate, ronda.remove);

/* Jenis surat & alur ACC */
const canTypes = authorize('letters.types');
const typeRules = (required) => [
  field(required)('nama').trim().isLength({ min: 3, max: 100 }).withMessage('Nama jenis surat minimal 3 karakter'),
  body('deskripsi').optional({ values: 'null' }).isLength({ max: 255 }),
  body('wajib_data_pemohon').optional().isBoolean().toBoolean(),
  body('is_active').optional().isBoolean().toBoolean(),
  field(required)('approvers').isArray({ min: 1, max: 10 }).withMessage('Tambahkan minimal satu approver'),
];
router.get('/letter-types/options', letterTypes.options);
router.get('/letter-types/roles', canTypes, letterTypes.roles);
router.get('/letter-types', canTypes, letterTypes.list);
router.post('/letter-types', canTypes, typeRules(true), validate, letterTypes.create);
router.put('/letter-types/:id', canTypes, idParam, typeRules(false), validate, letterTypes.update);
router.delete('/letter-types/:id', canTypes, idParam, validate, letterTypes.remove);

/* Surat keterangan */
const nikRule = (name, label) =>
  body(name).optional({ values: 'falsy' }).trim().matches(/^\d{16}$/).withMessage(`${label} harus 16 digit angka`);
const letterRules = (required) => {
  const f = field(required);
  return [
    f('letter_type_id').isInt({ min: 1 }).withMessage('Pilih jenis surat').toInt(),
    f('keperluan').trim().isLength({ min: 3, max: 255 }).withMessage('Keperluan wajib diisi'),
    optionalDate('tanggal_pengajuan'),
    optionalDate('tanggal_pelaksanaan'),
    body('user_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('Warga tidak valid').toInt(),
    body('pemohon_nama').optional({ values: 'falsy' }).trim().isLength({ min: 3, max: 120 }).withMessage('Nama minimal 3 karakter'),
    nikRule('pemohon_nik', 'NIK'),
    nikRule('pemohon_no_kk', 'No. KK'),
    optionalDate('pemohon_tanggal_lahir'),
    body('pemohon_alamat').optional({ values: 'falsy' }).trim().isLength({ min: 5, max: 255 }).withMessage('Alamat minimal 5 karakter'),
  ];
};
router.get('/letters/mine', letters.mine);
router.get('/letters', authorize(...LETTER_STAFF), letters.list);
router.get('/letters/:id', idParam, validate, letters.detail);
router.post('/letters', letterRules(true), validate, letters.create);
router.put('/letters/:id', idParam, letterRules(false), validate, letters.update);
router.delete('/letters/:id', idParam, validate, letters.remove);
router.post('/letters/:id/acc', authorize('letters.acc'), idParam, validate, letters.acc);
router.post(
  '/letters/:id/reject',
  authorize(...LETTER_STAFF),
  idParam,
  body('alasan').trim().isLength({ min: 3, max: 255 }).withMessage('Alasan penolakan wajib diisi'),
  validate,
  letters.reject
);

export default router;
