import { z } from 'zod';
import { readBoundedJson } from '../../core/security';
export class ApiError extends Error {
  constructor(public status: number, public code: string, public detail?: unknown) { super(code); }
}
export const fail = (status: number, code: string, detail?: unknown): never => { throw new ApiError(status, code, detail); };
export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
}
export async function body<T extends z.ZodTypeAny>(request: Request, schema: T, limit = 65536): Promise<z.infer<T>> {
  let raw: unknown;
  try { raw = await readBoundedJson(request, limit); } catch { fail(400, 'INVALID_BODY'); }
  const r = schema.safeParse(raw);
  if (!r.success) fail(422, 'VALIDATION', r.error.issues.map(i => ({ path: i.path.join('.'), message: i.message })).slice(0, 20));
  return r.data as z.infer<T>;
}
export function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? '0.0.0.0';
}
