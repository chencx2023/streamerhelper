import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

async function proxyToBackend(
  request: NextRequest,
  context: { params: { path: string[] } }
): Promise<Response> {
  const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
  const joinedPath = (context.params.path || []).map(encodeURIComponent).join('/');
  const search = request.nextUrl.search || '';
  const targetUrl = `${backendUrl.replace(/\/+$/, '')}/api/${joinedPath}${search}`;

  const forwardHeaders = new Headers();
  for (const headerName of ['content-type', 'accept', 'origin', 'last-event-id']) {
    const val = request.headers.get(headerName);
    if (val) {
      forwardHeaders.set(headerName, val);
    }
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers: forwardHeaders,
    body,
    cache: 'no-store',
    redirect: 'manual',
    signal: request.signal,
  });

  const respHeaders = new Headers();
  for (const headerName of ['content-type', 'content-disposition', 'cache-control', 'x-accel-buffering']) {
    const val = upstream.headers.get(headerName);
    if (val) {
      respHeaders.set(headerName, val);
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders,
  });
}

export async function GET(req: NextRequest, ctx: { params: { path: string[] } }) {
  return proxyToBackend(req, ctx);
}

export async function POST(req: NextRequest, ctx: { params: { path: string[] } }) {
  return proxyToBackend(req, ctx);
}

export async function PUT(req: NextRequest, ctx: { params: { path: string[] } }) {
  return proxyToBackend(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: { params: { path: string[] } }) {
  return proxyToBackend(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: { params: { path: string[] } }) {
  return proxyToBackend(req, ctx);
}

export async function OPTIONS(req: NextRequest, ctx: { params: { path: string[] } }) {
  return proxyToBackend(req, ctx);
}
