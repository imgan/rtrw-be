-- Role & hak akses. permissions = JSON array key (lihat src/config/permissions.js), '*' = semua.
CREATE TABLE IF NOT EXISTS roles (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama          VARCHAR(60)   NOT NULL,
  slug          VARCHAR(40)   NOT NULL,
  deskripsi     VARCHAR(255)  NULL,
  permissions   TEXT          NOT NULL,
  is_system     TINYINT(1)    NOT NULL DEFAULT 0,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_roles_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Warga login dengan NIK/No. WA + PIN; akun pengurus juga punya username + password.
CREATE TABLE IF NOT EXISTS users (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username        VARCHAR(50)   NULL,
  password_hash   VARCHAR(100)  NULL,
  role_id         INT UNSIGNED  NOT NULL,
  nik             CHAR(16)      NOT NULL,
  no_kk           CHAR(16)      NULL,
  nama            VARCHAR(120)  NOT NULL,
  no_wa           VARCHAR(16)   NULL,
  email           VARCHAR(120)  NULL,
  jenis_kelamin   ENUM('L','P') NULL,
  tanggal_lahir   DATE          NULL,
  alamat          VARCHAR(255)  NULL,
  blok            VARCHAR(10)   NULL,
  no_rumah        VARCHAR(10)   NULL,
  status_hunian   ENUM('tetap','kontrak','kost') NOT NULL DEFAULT 'tetap',
  jabatan         VARCHAR(60)   NULL,
  status_keluarga ENUM('suami','istri','anak','lainnya') NULL,
  keberadaan      ENUM('netap','pindah','meninggal') NOT NULL DEFAULT 'netap',
  pin_hash       VARCHAR(100)  NOT NULL,
  must_change_pin       TINYINT(1)   NOT NULL DEFAULT 0,
  must_change_password  TINYINT(1)   NOT NULL DEFAULT 0,
  token_version         INT UNSIGNED NOT NULL DEFAULT 0,
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  last_login_at   DATETIME      NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_nik (nik),
  UNIQUE KEY uq_users_no_wa (no_wa),
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_nama (nama),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Konten beranda (hero, statistik, siaga, wilayah, footer) disimpan sebagai JSON per key.
CREATE TABLE IF NOT EXISTS settings (
  `key`       VARCHAR(50)  NOT NULL PRIMARY KEY,
  `value`     LONGTEXT     NOT NULL,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kategori           VARCHAR(50)   NOT NULL,
  warna              ENUM('green','blue','red','amber') NOT NULL DEFAULT 'green',
  judul              VARCHAR(160)  NOT NULL,
  isi                TEXT          NOT NULL,
  tanggal            DATE          NOT NULL,
  penanggung_jawab   VARCHAR(120)  NULL,
  is_published       TINYINT(1)    NOT NULL DEFAULT 1,
  created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_announcements_tanggal (tanggal)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cash_transactions (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tanggal     DATE           NOT NULL,
  uraian      VARCHAR(200)   NOT NULL,
  kategori    VARCHAR(50)    NOT NULL,
  jenis       ENUM('masuk','keluar') NOT NULL,
  nominal     DECIMAL(14,0)  NOT NULL,
  created_by  INT UNSIGNED   NULL,
  created_at  DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_cash_tanggal (tanggal)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contacts (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama        VARCHAR(100)  NOT NULL,
  keterangan  VARCHAR(150)  NULL,
  telepon     VARCHAR(30)   NULL,
  aksi        ENUM('telepon','whatsapp') NOT NULL DEFAULT 'telepon',
  tone        ENUM('primary','default','danger') NOT NULL DEFAULT 'default',
  urutan      INT           NOT NULL DEFAULT 0,
  is_active   TINYINT(1)    NOT NULL DEFAULT 1,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Slider gambar di atas sambutan beranda
CREATE TABLE IF NOT EXISTS sliders (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  judul         VARCHAR(120)  NULL,
  keterangan    VARCHAR(255)  NULL,
  gambar        VARCHAR(255)  NOT NULL,
  tautan        VARCHAR(255)  NULL,
  teks_tombol   VARCHAR(40)   NULL,
  urutan        INT           NOT NULL DEFAULT 0,
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Kegiatan warga; fotos = JSON array URL gambar, foto pertama jadi sampul
CREATE TABLE IF NOT EXISTS activities (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  judul              VARCHAR(160)  NOT NULL,
  kategori           VARCHAR(50)   NOT NULL,
  deskripsi          TEXT          NOT NULL,
  tanggal            DATE          NOT NULL,
  waktu              VARCHAR(40)   NULL,
  lokasi             VARCHAR(120)  NULL,
  penanggung_jawab   VARCHAR(120)  NULL,
  fotos              TEXT          NULL,
  is_published       TINYINT(1)    NOT NULL DEFAULT 1,
  created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_activities_tanggal (tanggal)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Fasilitas umum lingkungan
CREATE TABLE IF NOT EXISTS facilities (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama               VARCHAR(120)  NOT NULL,
  kategori           VARCHAR(50)   NOT NULL,
  deskripsi          TEXT          NULL,
  lokasi             VARCHAR(120)  NULL,
  kondisi            ENUM('baik','perbaikan','rusak') NOT NULL DEFAULT 'baik',
  jam_operasional    VARCHAR(80)   NULL,
  penanggung_jawab   VARCHAR(120)  NULL,
  fotos              TEXT          NULL,
  urutan             INT           NOT NULL DEFAULT 0,
  is_active          TINYINT(1)    NOT NULL DEFAULT 1,
  created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pembangunan lingkungan
CREATE TABLE IF NOT EXISTS projects (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama_kegiatan   VARCHAR(160)  NOT NULL,
  no_sk           VARCHAR(60)   NULL,
  tgl_sk          DATE          NULL,
  tgl_mulai       DATE          NULL,
  tgl_selesai     DATE          NULL,
  nilai           DECIMAL(14,0) NOT NULL DEFAULT 0,
  asal_projek     VARCHAR(120)  NULL,
  volume          VARCHAR(60)   NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_projects_mulai (tgl_mulai)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pembayaran iuran warga per bulan
CREATE TABLE IF NOT EXISTS payments (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED  NOT NULL,
  tanggal     DATE          NOT NULL,
  keterangan  VARCHAR(200)  NOT NULL,
  nominal     DECIMAL(14,0) NOT NULL,
  bulan       TINYINT UNSIGNED NOT NULL,
  tahun       SMALLINT UNSIGNED NOT NULL,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_payments_periode (tahun, bulan),
  CONSTRAINT fk_payments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Surat keterangan: ACC berurutan sekretaris -> bendahara -> ketua
-- Jenis surat & alur ACC: tiap jenis punya daftar role approver berurutan.
CREATE TABLE IF NOT EXISTS letter_types (
  id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama                VARCHAR(100)  NOT NULL,
  deskripsi           VARCHAR(255)  NULL,
  wajib_data_pemohon  TINYINT(1)    NOT NULL DEFAULT 1,
  is_active           TINYINT(1)    NOT NULL DEFAULT 1,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_letter_types_nama (nama)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS letter_type_approvers (
  letter_type_id  INT UNSIGNED     NOT NULL,
  urutan          TINYINT UNSIGNED NOT NULL,
  role_id         INT UNSIGNED     NOT NULL,
  PRIMARY KEY (letter_type_id, urutan),
  CONSTRAINT fk_lta_type FOREIGN KEY (letter_type_id) REFERENCES letter_types(id) ON DELETE CASCADE,
  CONSTRAINT fk_lta_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Data pemohon (pemohon_*) diisi warga saat mengajukan dan dipakai apa adanya di surat cetak.
CREATE TABLE IF NOT EXISTS letters (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id                INT UNSIGNED  NOT NULL,
  letter_type_id         INT UNSIGNED  NULL,
  nomor_surat            VARCHAR(60)   NULL,
  nomor_tahun            SMALLINT UNSIGNED NULL,
  nomor_urut             INT UNSIGNED  NULL,
  tanggal_pengajuan      DATE          NOT NULL,
  jenis_surat            VARCHAR(100)  NOT NULL,
  keperluan              VARCHAR(255)  NOT NULL,
  tanggal_pelaksanaan    DATE          NULL,
  pemohon_nama           VARCHAR(120)  NULL,
  pemohon_nik            CHAR(16)      NULL,
  pemohon_no_kk          CHAR(16)      NULL,
  pemohon_tanggal_lahir  DATE          NULL,
  pemohon_alamat         VARCHAR(255)  NULL,
  status                 ENUM('diajukan','diproses','disetujui','ditolak') NOT NULL DEFAULT 'diajukan',
  alasan_tolak           VARCHAR(255)  NULL,
  created_at             DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_letters_nomor (nomor_tahun, nomor_urut),
  KEY idx_letters_status (status),
  CONSTRAINT fk_letters_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_letters_type FOREIGN KEY (letter_type_id) REFERENCES letter_types(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Salinan alur ACC saat surat diajukan, agar perubahan alur tidak mengubah surat yang sedang berjalan.
CREATE TABLE IF NOT EXISTS letter_approvals (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  letter_id    INT UNSIGNED     NOT NULL,
  urutan       TINYINT UNSIGNED NOT NULL,
  role_id      INT UNSIGNED     NULL,
  role_nama    VARCHAR(60)      NOT NULL,
  approved_by  INT UNSIGNED     NULL,
  approved_at  DATETIME         NULL,
  UNIQUE KEY uq_letter_approvals_step (letter_id, urutan),
  CONSTRAINT fk_la_letter FOREIGN KEY (letter_id) REFERENCES letters(id) ON DELETE CASCADE,
  CONSTRAINT fk_la_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL,
  CONSTRAINT fk_la_user FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Struktur kepengurusan RT/RW
CREATE TABLE IF NOT EXISTS officials (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama          VARCHAR(120)  NOT NULL,
  jabatan       VARCHAR(120)  NOT NULL,
  satuan        VARCHAR(20)   NOT NULL DEFAULT 'RW',
  label         VARCHAR(60)   NULL,
  warna         ENUM('blue','green','dark','amber') NOT NULL DEFAULT 'blue',
  nik           CHAR(16)      NULL,
  no_wa         VARCHAR(20)   NULL,
  domisili      VARCHAR(160)  NULL,
  foto          VARCHAR(255)  NULL,
  no_sk         VARCHAR(60)   NULL,
  status_label  VARCHAR(60)   NULL,
  is_utama      TINYINT(1)    NOT NULL DEFAULT 0,
  urutan        INT           NOT NULL DEFAULT 0,
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_officials_satuan (satuan)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS official_mutations (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  official_id       INT UNSIGNED  NULL,
  tanggal_efektif   DATE          NOT NULL,
  jabatan           VARCHAR(120)  NOT NULL,
  pejabat_lama      VARCHAR(120)  NULL,
  keterangan_lama   VARCHAR(80)   NULL,
  pejabat_baru      VARCHAR(120)  NOT NULL,
  keterangan_baru   VARCHAR(80)   NULL,
  no_sk             VARCHAR(60)   NULL,
  status            ENUM('disahkan','diproses','ditolak') NOT NULL DEFAULT 'disahkan',
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_mutations_tanggal (tanggal_efektif),
  CONSTRAINT fk_mutations_official FOREIGN KEY (official_id) REFERENCES officials(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- Jadwal ronda: satu periode (mis. Juni–Desember), petugas dibagi bergilir setiap malam Minggu (Sabtu).
CREATE TABLE IF NOT EXISTS ronda_schedules (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nama             VARCHAR(120)     NOT NULL,
  tanggal_mulai    DATE             NOT NULL,
  tanggal_selesai  DATE             NOT NULL,
  orang_per_malam  TINYINT UNSIGNED NOT NULL,
  catatan          VARCHAR(255)     NULL,
  created_at       DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Peserta periode (urutan = urutan giliran) dan petugas per malam.
CREATE TABLE IF NOT EXISTS ronda_participants (
  schedule_id  INT UNSIGNED      NOT NULL,
  user_id      INT UNSIGNED      NOT NULL,
  urutan       SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (schedule_id, user_id),
  CONSTRAINT fk_rp_schedule FOREIGN KEY (schedule_id) REFERENCES ronda_schedules(id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ronda_assignments (
  schedule_id  INT UNSIGNED NOT NULL,
  tanggal      DATE         NOT NULL,
  user_id      INT UNSIGNED NOT NULL,
  PRIMARY KEY (schedule_id, tanggal, user_id),
  KEY idx_ra_user (user_id, tanggal),
  CONSTRAINT fk_ra_schedule FOREIGN KEY (schedule_id) REFERENCES ronda_schedules(id) ON DELETE CASCADE,
  CONSTRAINT fk_ra_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- OTP ganti No. WhatsApp: satu permintaan aktif per pengguna, kode disimpan sebagai hash.
CREATE TABLE IF NOT EXISTS phone_change_otps (
  user_id     INT UNSIGNED     NOT NULL PRIMARY KEY,
  no_wa       VARCHAR(16)      NOT NULL,
  otp_hash    VARCHAR(100)     NOT NULL,
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  sent_at     DATETIME         NOT NULL,
  expires_at  DATETIME         NOT NULL,
  CONSTRAINT fk_pco_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
