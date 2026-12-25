import { NextResponse, type NextRequest } from 'next/server';
import { EXAMPLE } from '@/lib/v31/types';

// The example server must never forward even a direct /api request to FastAPI.
export function middleware(request: NextRequest) {
  if (!EXAMPLE) return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (path === '/api' || path.startsWith('/api/')) return new NextResponse(null, { status: 403 });
  if (path === '/' || /^\/discover(\/[^/]+\/[^/]+)?$/.test(path) || /^\/topics\/[^/]+$/.test(path)) {
    return NextResponse.next();
  }
  return NextResponse.redirect(new URL('/', request.url));
}

export const config = { matcher: ['/((?!_next/|icon.svg|favicon.ico|v31/).*)'] };
