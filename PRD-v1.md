# Product Requirements Document (PRD): Open-Source Agentic Calendar System

* **Versi Dokumen:** 1.0
* **Status:** Ready for Development
* **Target Repositori:** Open-Source (Self-Hosted)
* **Core Stack:** Next.js (App Router) + shadcn/ui + Google Calendar API + n8n

---

## 1. Executive Summary & Problem Statement

### 1.1 Latar Belakang Masalah
Aplikasi kalender konvensional menuntut input manual yang kaku untuk setiap perubahan jadwal, sementara aplikasi kalender berbasis AI komersial umumnya bersifat *closed-source*, berbayar mahal, dan mengharuskan pengguna menyerahkan data jadwal pribadi ke server pihak ketiga. Di sisi lain, sistem notifikasi bawaan kalender sering kali terlewat karena tidak terintegrasi dengan kanal komunikasi harian pengguna (seperti Telegram atau WhatsApp).

### 1.2 Solusi Produk
Membangun sistem kalender web *open-source* dan *self-hosted* yang menjadikan **Google Calendar sebagai Single Source of Truth (SSOT)**. Sistem memadukan antarmuka manajemen jadwal manual yang cepat dengan asisten *AI Agent* berbasis *prompt* (diorkestrasi melalui **n8n**), tanpa memerlukan database aplikasi terpusat (*stateless authentication* via *encrypted HTTP-only cookies*), serta dilengkapi mesin pengingat (*reminder*) latar belakang lintas platform (Desktop & Android).

### 1.3 Goals & Success Metrics
* **Zero-Database Deployment:** Pengguna dapat menjalankan aplikasi web cukup dengan konfigurasi `.env` tanpa perlu melakukan *setup* atau migrasi database SQL/NoSQL.
* **Sub-2s Manual CRUD:** Operasi pembuatan, pembaruan, dan penghapusan jadwal secara manual terasa instan dengan *optimistic UI update*.
* **Safe Agentic Execution:** 100% aksi destruktif atau ambigu dari *prompt* AI melewati tahap konfirmasi pengguna (*Human-in-the-Loop*) sebelum mengubah data di Google Calendar.
* **Cross-Platform Reliability:** Sinkronisasi dua arah antara web Next.js dan aplikasi Google Calendar Android berjalan konsisten dengan notifikasi pengingat otomatis dari n8n.

---

## 2. Target Audience & Deployment Scope

### 2.1 User Persona
* **Self-Hoster / Developer / Power User:** Individu yang menginginkan antarmuka kalender modern dengan kemampuan asisten AI kustom, memiliki kontrol penuh atas kredensial Google Cloud dan instance **n8n** pribadi, serta mengutamakan privasi data.

### 2.2 Scope Boundary (Single-User Self-Hosted)
* Sistem dirancang dengan model **1 Instance = 1 Owner** (atau terbatas pada daftar *Test Users* di Google Cloud Console milik *self-hoster*).
* Fitur *Background Cron Reminder* di n8n terikat pada kredensial OAuth pemilik *instance* n8n, sehingga tidak ditujukan untuk skenario *multi-tenant SaaS* publik.

---

## 3. User Stories

* **US-01 (Stateless Auth):** Sebagai pengguna, saya ingin menghubungkan akun Google Calendar saya dalam satu klik tanpa membuat akun baru atau menyimpan password di database aplikasi.
* **US-02 (Manual Scheduling):** Sebagai pengguna, saya ingin melihat jadwal dalam tampilan Bulanan, Mingguan, dan Harian, serta menambah, mengedit, menggeser (*drag-and-drop*), atau menghapus jadwal secara manual.
* **US-03 (Agentic Natural Language):** Sebagai pengguna, saya ingin mengetik instruksi bahasa alami (misal: *"Geser meeting besok ke jam 7 malam dan set reminder 30 menit sebelumnya"*) agar agen AI mengecek konflik jadwal dan mengeksekusinya secara otomatis.
* **US-04 (Human-in-the-Loop Safety):** Sebagai pengguna, ketika perintah saya ambigu atau berpotensi menghapus/mengubah banyak jadwal sekaligus, saya ingin melihat pratinjau (*preview*) atau pertanyaan klarifikasi sebelum perubahan diterapkan ke Google Calendar.
* **US-05 (Proactive Multi-Channel Reminder):** Sebagai pengguna, saya ingin menerima pengingat otomatis di Telegram/WhatsApp/Discord 15–30 menit sebelum jadwal dimulai, bahkan saat browser atau laptop saya dalam keadaan mati.
* **US-06 (Mobile Access & Sync):** Sebagai pengguna Android, saya ingin mengakses antarmuka web sebagai aplikasi (PWA) serta memastikan setiap perubahan dari aplikasi Google Calendar bawaan HP otomatis tercermin di web.

---

## 4. Functional Requirements (FR)

### FR-1: Stateless Authentication & Session Management
* **FR-1.1:** Menyediakan alur Google OAuth 2.0 dengan *scope* minimum `https://www.googleapis.com/auth/calendar.events` dan `access_type=offline` (`prompt=consent`) untuk memperoleh `refresh_token`.
* **FR-1.2:** Menyimpan hanya payload minimal (`access_token`, `refresh_token`, `expires_at`) ke dalam *Encrypted HTTP-Only, Secure, SameSite=Lax Cookie* menggunakan `iron-session` atau `jose` agar ukuran *cookie* tetap jauh di bawah batas **4KB (4096 bytes)** browser.
* **FR-1.3:** Menyediakan mekanisme *auto-refresh* `access_token` secara transparan di sisi server (Next.js) sebelum memanggil Google API atau meneruskan token ke n8n.
* **FR-1.4:** Menangani kondisi *token revoked/expired* (termasuk batas kedaluwarsa 7 hari pada Google OAuth *Testing Mode*) dengan menghapus *cookie* secara bersih dan menampilkan banner/tombol *"Reconnect Google Calendar"* tanpa menyebabkan *crash* pada UI.

### FR-2: Manual Calendar Interface (Next.js + shadcn/ui)
* **FR-2.1:** Menampilkan kalender interaktif dengan opsi tampilan *Month*, *Week*, dan *Day* beserta indikator garis waktu saat ini (*current time indicator*).
* **FR-2.2:** Mendukung klik slot kosong untuk membuka modal pembuatan acara (`Dialog`/`Sheet`) dengan field: Judul, Tanggal & Waktu Mulai/Selesai, Deskripsi, Lokasi, dan Pengaturan Reminder.
* **FR-2.3:** Mendukung edit dan hapus jadwal eksisting secara manual melalui *detail popover/dialog*.
* **FR-2.4:** Menyediakan dukungan PWA (`manifest.json` & ikon aplikasi) agar dapat di-install ke *Home Screen* Android.

### FR-3: Agentic Command Center & n8n Orchestration
* **FR-3.1:** Menyediakan *Agentic Command Bar* (dapat diakses via *floating input* maupun pintasan keyboard `Cmd+K` / `Ctrl+K`).
* **FR-3.2:** Next.js API Route (`/api/agent`) membungkus *prompt* pengguna dengan konteks `currentDateTime` dan `timezone` lokal browser, lalu mengirimkannya ke Webhook n8n bersama *header* `Authorization: Bearer <access_token>` dan `X-Webhook-Secret`.
* **FR-3.3:** Agen AI di n8n wajib memanggil *tool* `Get Events` terlebih dahulu untuk memeriksa jadwal eksisting sebelum melakukan operasi `Create`, `Update`, atau `Delete`.
* **FR-3.4:** **Human-in-the-Loop (Clarification & Confirmation):** Jika agen mendeteksi lebih dari satu jadwal yang cocok dengan deskripsi pengguna, atau perintah bersifat destruktif (`DELETE` / mutasi massal), agen mengembalikan status `REQUIRES_CONFIRMATION` beserta daftar opsi/pratinjau ke UI web. Eksekusi mutasi ke Google API hanya berjalan setelah pengguna menekan tombol *"Konfirmasi"* di web.
* **FR-3.5:** Setelah mutasi berhasil, UI Next.js otomatis melakukan *re-fetch* data kalender dan menampilkan notifikasi ringkasan tindakan agen (`Sonner` toast).

### FR-4: Background Smart Reminder Engine (n8n Cron)
* **FR-4.1:** Menyediakan template *workflow* `cron-reminder.json` dengan *Schedule Trigger* (interval default setiap 5 menit).
* **FR-4.2:** Mengambil jadwal yang akan dimulai dalam rentang waktu 15–30 menit ke depan menggunakan kredensial OAuth internal n8n milik *self-hoster*.
* **FR-4.3:** Menerapkan mekanisme deduplikasi menggunakan *n8n Workflow Static Data* berdasarkan kombinasi `event.id` dan `event.start.dateTime` agar satu jadwal tidak memicu notifikasi berulang, tetapi tetap mengirim ulang pengingat jika jadwal tersebut digeser ke waktu baru.
* **FR-4.4:** Mendukung pengiriman notifikasi ke minimal satu kanal default (Telegram Bot) yang mudah diganti ke WhatsApp atau Discord.

---

## 5. Non-Functional Requirements (NFR)

* **NFR-1 (Security):** Webhook n8n tidak boleh diekspos langsung ke browser klien; seluruh komunikasi harus melalui Next.js API Route dengan validasi `X-Webhook-Secret`. Token OAuth tidak pernah dicatat (*logged*) dalam *plain text* di konsol server maupun riwayat eksekusi n8n jika memungkinkan.
* **NFR-2 (Timezone Consistency):** Seluruh komunikasi waktu antara Next.js, AI Agent n8n, dan Google Calendar API wajib menggunakan format ISO 8601 lengkap dengan *offset* zona waktu eksplisit (contoh: `2026-12-14T19:00:00+07:00`).
* **NFR-3 (Concurrency & Sync):** *Frontend* menggunakan *data fetching library* (TanStack Query / SWR) dengan fitur *deduplication* permintaan paralel (mencegah *race condition* saat *refresh token* terjadi bersamaan) serta *revalidation on window focus* agar perubahan dari aplikasi Google Calendar Android langsung terlihat saat tab web dibuka kembali.
* **NFR-4 (Open-Source Readiness):** Repositori menyertakan `.env.example`, folder `/n8n-workflows/*.json` yang siap *import*, dan `README.md` langkah demi langkah (termasuk panduan konfigurasi Google Cloud OAuth *Testing Mode*).

---

## 6. Acceptance Criteria (Kriteria Penerimaan)

1. **Autentikasi & Ukuran Cookie:**
   * Pengguna berhasil login via Google OAuth dan diarahkan kembali ke dashboard kalender.
   * Ukuran *cookie* sesi terenkripsi di DevTools browser tercatat kurang dari **3.5 KB**.
   * Ketika `access_token` kedaluwarsa setelah 1 jam, pengguna tetap dapat memuat dan membuat jadwal baru tanpa diminta login ulang.
2. **Alur Manual:**
   * Jadwal yang dibuat di web muncul di aplikasi Google Calendar Android dalam waktu kurang dari 5 detik.
   * Jadwal yang diubah di aplikasi Google Calendar Android terbarui di web saat halaman di-fokuskan kembali atau di-refresh.
3. **Alur Agentic & Konfirmasi:**
   * Perintah *"Buat jadwal belajar besok jam 8 malam selama 2 jam"* berhasil membuat *event* di tanggal dan zona waktu yang akurat.
   * Perintah *"Hapus meeting hari Kamis"* ketika terdapat 2 jadwal *meeting* di hari Kamis tidak langsung menghapus data, melainkan memunculkan kartu pilihan konfirmasi di UI web.
4. **Alur Reminder Latar Belakang:**
   * Meskipun tab browser ditutup sepenuhnya, 15–30 menit sebelum jadwal dimulai, pengguna menerima tepat 1 pesan pengingat di kanal notifikasi n8n.

---

## 7. Out of Scope (Untuk Versi 1.0)

* Dukungan *multi-account* dalam satu sesi browser secara bersamaan.
* Penyimpanan riwayat percakapan (*chat history*) AI jangka panjang di database server.
* Integrasi kalender non-Google (Apple iCloud Calendar / Microsoft Outlook).
* Fitur undangan peserta (*attendees management*) dan sinkronisasi Google Meet link otomatis.

---

## 8. Milestones & Delivery Plan

* **Milestone 1 — Core Auth & API Proxy:** Setup Next.js, `shadcn/ui`, *stateless encrypted cookie session* (maks < 3.5 KB), *token auto-refresh*, dan handler kedaluwarsa OAuth 7 hari.
* **Milestone 2 — Calendar UI & Manual CRUD:** Implementasi tampilan kalender Bulanan/Mingguan/Harian, modal CRUD manual, *window-focus revalidation*, dan konfigurasi PWA Android.
* **Milestone 3 — n8n Agentic Workflow & HITL:** Pembuatan `agent-calendar.json` dengan validasi zona waktu ISO 8601, integrasi *Command Bar* (`Cmd+K`), dan UI kartu konfirmasi *Human-in-the-Loop*.
* **Milestone 4 — n8n Cron Reminder & Documentation:** Pembuatan `cron-reminder.json` dengan logika deduplikasi berbasis `event.id + start_time`, serta penyusunan `README.md` untuk rilis *open-source*.