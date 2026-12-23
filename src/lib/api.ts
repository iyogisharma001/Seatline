import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from './errors';

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route handler so domain errors become consistent JSON responses. */
export function route<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (error) {
      if (error instanceof AppError) {
        return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status });
      }
      if (error instanceof ZodError) {
        const message = error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
        return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message } }, { status: 400 });
      }
      if (error instanceof SyntaxError) {
        return NextResponse.json({ error: { code: 'BAD_JSON', message: 'Request body must be valid JSON.' } }, { status: 400 });
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return NextResponse.json({ error: { code: 'DUPLICATE', message: 'That record already exists.' } }, { status: 409 });
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'That record does not exist.' } }, { status: 404 });
      }
      console.error(error);
      return NextResponse.json({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }, { status: 500 });
    }
  };
}

/**
 * The address our own reverse proxy saw. It appends that address last; anything
 * before it was sent by the client and can be forged.
 */
export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || req.headers.get('x-real-ip') || 'local';
}
