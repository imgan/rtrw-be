// Jenis surat bawaan; alur ACC bawaannya Sekretaris → Bendahara → Ketua (slug role).
export const DEFAULT_LETTER_TYPES = [
  'Surat Pengantar KTP',
  'Surat Pengantar KK',
  'Surat Keterangan Domisili',
  'Surat Keterangan Usaha',
  'Surat Keterangan Tidak Mampu',
  'Surat Pengantar SKCK',
  'Surat Keterangan Kematian',
];
export const DEFAULT_APPROVER_SLUGS = ['sekretaris', 'bendahara', 'ketua'];

// Hak ACC lama per tahap, diganti satu hak "letters.acc"; tahapnya kini ditentukan role di alur jenis surat.
export const LEGACY_ACC_PERMISSIONS = ['letters.acc_sekretaris', 'letters.acc_bendahara', 'letters.acc_ketua'];
