import { NextResponse } from 'next/server';
import { route } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';

export const GET = route(async () => NextResponse.json({ user: await getCurrentUser() }));
