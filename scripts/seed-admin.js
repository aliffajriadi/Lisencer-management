'use strict';

require('dotenv').config();

const readline = require('readline');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.log('\n=== Lucifer License System — Seed Admin ===\n');

  const admins = await prisma.adminUser.findMany({ select: { username: true } });
  if (admins.length) console.log(`Admin yang sudah ada: ${admins.map((a) => a.username).join(', ')}\nPakai username itu untuk reset password.\n`);

  const username = (await question('Admin username: ')).trim(); //asdwadwad
  if (!username) { console.error('Username cannot be empty.'); process.exit(1); }

  const password = (await question('Admin password: ')).trim();
  if (password.length < 8) { console.error('Password must be at least 8 characters.'); process.exit(1); }

  const existing = await prisma.adminUser.findUnique({ where: { username } });
  if (existing && (await question(`Admin "${username}" sudah ada. Ganti password-nya? (y/N): `)).trim().toLowerCase() !== 'y') {
    console.log('Dibatalkan.');
    process.exit(0);
  }
  rl.close();

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.adminUser.upsert({ where: { username }, update: { passwordHash }, create: { username, passwordHash } });

  console.log(`\n✓ Password admin "${username}" ${existing ? 'diganti' : 'dibuat'}.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
}).finally(() => prisma.$disconnect());
