import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { syncAdminAccount } from '@/lib/admin-account';
import { hashPassword, verifyPassword } from '@/lib/auth-hash';
import { prisma } from '@/lib/db';

const newEmail = () => `admin-${randomUUID()}@test.local`;
const session = (userId: string) =>
  prisma.session.create({ data: { tokenHash: randomUUID(), userId, expiresAt: new Date(Date.now() + 60_000) } });

describe('admin account from the environment', () => {
  it('creates no admin when nothing is set, and rejects half-set or weak values', async () => {
    const before = await prisma.user.count();
    expect(await syncAdminAccount(prisma, {})).toBeNull();
    await expect(syncAdminAccount(prisma, { ADMIN_EMAIL: newEmail() })).rejects.toThrow('both');
    await expect(syncAdminAccount(prisma, { ADMIN_EMAIL: newEmail(), ADMIN_PASSWORD: 'short' })).rejects.toThrow('12');
    expect(await prisma.user.count()).toBe(before);
  });

  it('takes over an account a stranger registered with the admin email and signs them out', async () => {
    const email = newEmail();
    const stranger = await prisma.user.create({ data: { email, name: 'Stranger', passwordHash: await hashPassword('their-password') } });
    await session(stranger.id);
    const admin = await syncAdminAccount(prisma, { ADMIN_EMAIL: email.toUpperCase(), ADMIN_PASSWORD: 'a-long-test-password' });
    expect(admin).toMatchObject({ id: stranger.id, role: 'ADMIN' });
    expect(await verifyPassword('their-password', admin!.passwordHash)).toBe(false);
    expect(await verifyPassword('a-long-test-password', admin!.passwordHash)).toBe(true);
    expect(await prisma.session.count({ where: { userId: stranger.id } })).toBe(0);
  });

  it('keeps sessions when nothing changed, and demotes the previous admin when the email changes', async () => {
    const env = { ADMIN_EMAIL: newEmail(), ADMIN_PASSWORD: 'a-long-test-password' };
    const first = (await syncAdminAccount(prisma, env))!;
    await session(first.id);
    await syncAdminAccount(prisma, env);
    expect(await prisma.session.count({ where: { userId: first.id } })).toBe(1);

    const second = (await syncAdminAccount(prisma, { ...env, ADMIN_EMAIL: newEmail() }))!;
    expect(await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } })).toEqual([{ id: second.id }]);
  });
});

afterAll(() => prisma.$disconnect());
