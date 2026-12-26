# Lucifer License System

Sistem lisensi berbasis voucher untuk script Lucifer. Setiap lisensi terikat ke username Lucifer + satu jenis script dengan masa aktif dalam hari.

## Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Copy env
cp .env.example .env
# Edit .env — isi DATABASE_URL (MySQL) dan ganti SESSION_SECRET dengan string acak panjang

# 3. Push database schema (database MySQL harus sudah bisa diakses)
pnpm prisma db push

# 4. Buat admin pertama
pnpm seed:admin   # lupa password? jalankan lagi dengan username yang sama

# 5. Jalankan
pnpm dev
```

App berjalan di `http://localhost:3000`

## Routes

| URL | Deskripsi |
|-----|-----------|
| `GET /check` | Cek status lisensi (publik) |
| `GET /redeem` | Form redeem voucher (publik) |
| `GET /lang/en`, `/lang/id` | Ganti bahasa (tersimpan di cookie) |
| `GET /panduan` | Panduan untuk pembeli (publik) |
| `GET /admin/panduan` | Panduan untuk admin |
| `GET /admin` | Dashboard admin |
| `GET /admin/files` | Upload file script, dapat link `/raw/<id>` |
| `GET /raw/:id` | Isi file script sebagai teks (publik) |
| `POST /api/license/verify` | API untuk loader.lua |

## API Verify

```http
POST /api/license/verify
Content-Type: application/json

{ "user": "username_lucifer", "sc": "DF" }
```

Response valid:
```json
{ "valid": true, "expiresAt": "2026-09-15T00:00:00Z", "daysLeft": 12 }
```

Response tidak valid:
```json
{ "valid": false, "reason": "not_found" }
```

Reason: `not_found` | `expired` | `revoked` | `rate_limited`
