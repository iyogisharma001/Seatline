import type { PrismaClient } from '@prisma/client';
import { hashPassword, verifyPassword } from './auth-hash';

const MIN_PASSWORD_LENGTH = 12;

type AdminEnv = Partial<Record<string, string>>;

/**
 * Makes the account named by ADMIN_EMAIL / ADMIN_PASSWORD the only admin.
 * Runs with the seed, so changing either variable and seeding again rotates the login.
 * Returns the admin, or null when neither variable is set (no admin is created).
 */
export async function syncAdminAccount(prisma: PrismaClient, env: AdminEnv) {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const password = env.ADMIN_PASSWORD ?? '';
  if (!email && !password) return null;
  if (!email || !password) throw new Error('Set both ADMIN_EMAIL and ADMIN_PASSWORD, or neither.');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('ADMIN_EMAIL is not a valid email address.');
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    throw new Error(`ADMIN_PASSWORD must be ${MIN_PASSWORD_LENGTH} to 200 characters.`);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  const unchanged = existing?.role === 'ADMIN' && (await verifyPassword(password, existing.passwordHash));
  const passwordHash = unchanged ? existing.passwordHash : await hashPassword(password);

  return prisma.$transaction(async (tx) => {
    await tx.user.updateMany({ where: { role: 'ADMIN', email: { not: email } }, data: { role: 'USER' } });
    const admin = await tx.user.upsert({
      where: { email },
      update: { role: 'ADMIN', passwordHash },
      create: { email, name: 'Admin', role: 'ADMIN', passwordHash },
    });
    // Someone may have registered this email first, or the old password may have leaked: sign them out.
    if (!unchanged) await tx.session.deleteMany({ where: { userId: admin.id } });
    return admin;
  });
}
