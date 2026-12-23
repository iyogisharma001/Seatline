import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { clientIp, route } from '@/lib/api';
import { startSession, verifyPassword } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { rateLimit } from '@/lib/rateLimit';

const schema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });

export const POST = route(async (req: Request) => {
  await rateLimit(`login:${clientIp(req)}`, 20, 300);
  const body = schema.parse(await req.json());
  // Also limit per account: addresses can be forged or rotated, the target email cannot.
  await rateLimit(`login-email:${body.email}`, 10, 300);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  await startSession(user.id);
  return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});
