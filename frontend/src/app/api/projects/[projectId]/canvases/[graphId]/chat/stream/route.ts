import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: { projectId: string; graphId: string } }
) {
  const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
  const body = await request.arrayBuffer();
  const { projectId, graphId } = context.params;

  const upstream = await fetch(
    `${backendUrl.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/chat/stream`,
    {
      method: 'POST',
      headers: {
        'Content-Type': request.headers.get('content-type') || 'application/json',
        Accept: 'text/event-stream',
      },
      body,
      cache: 'no-store',
      signal: request.signal,
    }
  );

  if (!upstream.ok) {
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
