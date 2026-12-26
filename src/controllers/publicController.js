'use strict';

const { customAlphabet } = require('nanoid');
const prisma = require('../lib/prisma');
const { logger, redeemLog } = require('../lib/logger');
const cache = require('../lib/verifyCache');

// PIN alphabet — no 0/O/I/1
const pinNanoid = customAlphabet('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 10);

/** Generate PIN dan format sebagai XXXX-XXXX-XX */
function generatePin() {
  const raw = pinNanoid();
  return `${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8,10)}`;
}

/** Format PIN dari DB (tersimpan tanpa dash) ke tampilan */
function formatPin(pin) {
  if (!pin) return null;
  const raw = pin.replace(/-/g, '');
  return `${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8,10)}`;
}

// ─── /check ──────────────────────────────────────────────────────────────────

async function checkGet(req, res) {
  res.render('public/check', { query: null, licenses: null, username: '', error: null });
}

async function checkPost(req, res) {
  const username = (req.body.username || '').trim();
  if (!username) {
    return res.render('public/check', {
      query: username, licenses: null, username,
      error: res.locals.t("Masukkan username Lucifer kamu.", "Enter your Lucifer username."),
    });
  }

  try {
    const licenses = await prisma.license.findMany({
      where: { username: username.toLowerCase() },
      include: { scriptType: true },
      orderBy: { createdAt: 'desc' },
    });
    res.render('public/check', { query: username, licenses, username, error: null });
  } catch (err) {
    res.render('public/check', { query: username, licenses: null, username, error: res.locals.t("Terjadi kesalahan server.", "Something went wrong on the server.") });
  }
}

// ─── /redeem ─────────────────────────────────────────────────────────────────

async function redeemGet(req, res) {
  res.render('public/redeem', { success: null, error: null, username: '', code: '' });
}

// Cek voucher bisa dipakai atau tidak; dipakai di kedua langkah redeem
async function findUsableVoucher(code, t) {
  const voucher = await prisma.voucherCode.findUnique({ where: { code }, include: { scriptType: true } });
  if (!voucher) return { reason: 'voucher_not_found', error: t('Kode voucher tidak ditemukan.', 'Voucher code not found.') };
  if (voucher.usedAt || voucher.usedByUsername) return { reason: 'voucher_already_used', error: t('Kode voucher ini sudah pernah dipakai.', 'This voucher code has already been used.') };
  if (voucher.voided) return { reason: 'voucher_voided', error: t('Kode voucher ini sudah dibatalkan oleh admin.', 'This voucher code was cancelled by the admin.') };
  if (!voucher.scriptType.active) return { reason: 'script_type_inactive', error: t('Jenis script pada voucher ini sudah tidak aktif.', 'The script type on this voucher is no longer active.') };
  return { voucher };
}

// Langkah 1: hanya kode. Kalau valid, view membuka modal isi username
async function redeemCheckPost(req, res) {
  const code = (req.body.code || '').trim().toUpperCase();
  const render = (data) => res.render('public/redeem', { success: null, error: null, username: '', code, ...data });
  if (!code) return render({ error: res.locals.t('Masukkan kode voucher.', 'Enter a voucher code.') });

  try {
    const { voucher, reason, error } = await findUsableVoucher(code, res.locals.t);
    if (error) {
      redeemLog('', code, false, reason);
      return render({ error });
    }
    render({ voucher });
  } catch (err) {
    logger.error('redeem check error', { error: err.message });
    render({ error: res.locals.t('Terjadi kesalahan server. Coba lagi dalam beberapa saat.', 'Something went wrong on the server. Try again in a moment.') });
  }
}

async function redeemPost(req, res) {
  const username = (req.body.username || '').trim();
  const code = (req.body.code || '').trim().toUpperCase();

  try {
    // 1. Cari voucher
    const { voucher, reason, error } = await findUsableVoucher(code, res.locals.t);
    if (error) {
      redeemLog(username, code, false, reason);
      return res.render('public/redeem', { success: null, error, username, code });
    }

    if (!username) {
      return res.render('public/redeem', {
        success: null, error: res.locals.t('Masukkan username Lucifer kamu.', 'Enter your Lucifer username.'), username, code, voucher,
      });
    }

    // 2. Cek lisensi existing
    const usernameNorm = username.toLowerCase();
    const existingLicense = await prisma.license.findUnique({
      where: {
        username_scriptTypeId: {
          username: usernameNorm,
          scriptTypeId: voucher.scriptTypeId,
        },
      },
    });

    // Business rule §5.6: jika revoked, tidak otomatis pulih
    if (existingLicense && existingLicense.revoked) {
      redeemLog(username, code, false, 'license_revoked');
      return res.render('public/redeem', {
        success: null,
        error: res.locals.t("Lisensi kamu untuk script ini sedang dibekukan. Hubungi admin untuk mengaktifkan kembali sebelum memakai voucher.", "Your license for this script is suspended. Ask the admin to reactivate it before using a voucher."),
        username, code, voucher,
      });
    }

    // 3. Hitung expiresAt baru
    const now = new Date();
    let newExpiresAt;

    if (!existingLicense) {
      newExpiresAt = new Date(now.getTime() + voucher.durationDays * 86400000);
    } else if (existingLicense.expiresAt > now) {
      newExpiresAt = new Date(existingLicense.expiresAt.getTime() + voucher.durationDays * 86400000);
    } else {
      newExpiresAt = new Date(now.getTime() + voucher.durationDays * 86400000);
    }

    // 4. Generate PIN hanya jika registrasi pertama (belum ada PIN)
    const isNew = !existingLicense;
    const newPin = isNew ? generatePin() : null;

    // 5. Upsert license + tandai voucher (transaksi)
    const [updatedLicense] = await prisma.$transaction([
      prisma.license.upsert({
        where: { username_scriptTypeId: { username: usernameNorm, scriptTypeId: voucher.scriptTypeId } },
        create: {
          username: usernameNorm,
          scriptTypeId: voucher.scriptTypeId,
          expiresAt: newExpiresAt,
          managementPin: newPin,
        },
        update: {
          expiresAt: newExpiresAt,
          // PIN tidak pernah di-overwrite saat extend
        },
      }),
      prisma.voucherCode.update({
        where: { id: voucher.id },
        data: { usedByUsername: usernameNorm, usedAt: now },
      }),
    ]);

    redeemLog(username, code, true);
    // Invalidasi cache — expiresAt berubah atau lisensi baru dibuat
    cache.invalidate(usernameNorm, voucher.scriptType.code);

    return res.render('public/redeem', {
      success: {
        scriptType: voucher.scriptType.name,
        scriptCode: voucher.scriptType.code,
        expiresAt: newExpiresAt,
        durationDays: voucher.durationDays,
        isNew,
        managementPin: isNew ? newPin : null,
      },
      error: null,
      username,
      code: '',
    });
  } catch (err) {
    redeemLog(username, code, false, 'server_error');
    return res.render('public/redeem', {
      success: null,
      error: res.locals.t("Terjadi kesalahan server. Coba lagi dalam beberapa saat.", "Something went wrong on the server. Try again in a moment."),
      username, code,
    });
  }
}

// ─── /raw/:id ────────────────────────────────────────────────────────────────

async function rawFile(req, res) {
  // text/plain + nosniff: isi file tidak pernah dijalankan browser sebagai HTML
  res.type('text/plain').set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
  try {
    const file = await prisma.scriptFile.findUnique({ where: { id: req.params.id } });
    if (!file) return res.status(404).send('File not found');
    res.send(file.content);
  } catch (err) {
    logger.error('raw file error', { error: err.message });
    res.status(500).send('Server error');
  }
}

module.exports = { checkGet, checkPost, redeemGet, redeemCheckPost, redeemPost, rawFile };
