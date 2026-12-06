import { NextRequest, NextResponse } from 'next/server';

async function redirect(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{16}$/.test(code)) return new NextResponse(null, { status: 404 });
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return new NextResponse(null, { status: 503 });
  const response = await fetch(`${base.replace(/\/$/, '')}/r/${code}`, { method: request.method, redirect: 'manual', cache: 'no-store' });
  const location = response.headers.get('location');
  if (!location || !/^https?:\/\//.test(location)) return new NextResponse(null, { status: 404 });
  return new NextResponse(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer' } });
}
export const GET = redirect;
export const HEAD = redirect;
