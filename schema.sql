-- Skema Database Inventarisasi Inovasi BPS se-Banten (MariaDB / MySQL)
CREATE DATABASE IF NOT EXISTS `inovasi36`
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_uca1400_ai_ci;

USE `inovasi36`;

CREATE TABLE IF NOT EXISTS `inventarisasi_inovasi` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `nama_satker` VARCHAR(100) NOT NULL,
  `kategori_inovasi` VARCHAR(100) NOT NULL,
  `nama_inovasi` VARCHAR(255) NOT NULL,
  `deskripsi_inovasi` TEXT NOT NULL,
  `manfaat_tujuan_inovasi` TEXT NOT NULL,
  `pembuat_inovasi` VARCHAR(255) NOT NULL,
  `target_pengguna_inovasi` VARCHAR(255) NOT NULL,
  `waktu_mulai_pemberlakuan` VARCHAR(50) NOT NULL,
  `link_url_inovasi` VARCHAR(500) NULL,
  `link_buku_pedoman` VARCHAR(500) NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS `user` (
  `user` VARCHAR(50) NOT NULL,
  `password` VARCHAR(255) NOT NULL,
  `role` VARCHAR(50) NOT NULL,
  `satker` VARCHAR(100) NULL DEFAULT NULL,
  PRIMARY KEY (`user`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;
