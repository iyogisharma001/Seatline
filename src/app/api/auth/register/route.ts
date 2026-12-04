import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { clientIp, route } from '@/lib/api';
import { hashPassword, startSession } from '@/lib/auth';
import { conflict } from '@/lib/errors';
import { rateLimit } from '@/lib/rateLimit';

const schema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'must be at least 8 characters').max(200),
});

export const POST = route(async (req: Request) => {
  await rateLimit(`register:${clientIp(req)}`, 10, 600);
  const body = schema.parse(await req.json());
  if (await prisma.user.findUnique({ where: { email: body.email } })) {
    throw conflict('EMAIL_TAKEN', 'An account with that email already exists.');
  }
  const user = await prisma.user.create({
    data: { name: body.name, email: body.email, passwordHash: await hashPassword(body.password) },
    select: { id: true, name: true, email: true, role: true },
  });
  await startSession(user.id);
  return NextResponse.json({ user }, { status: 201 });
});
