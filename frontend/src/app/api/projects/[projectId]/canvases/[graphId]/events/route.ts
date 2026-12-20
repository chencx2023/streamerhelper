import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: { projectId: string; graphId: string } }
) {
  const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
  const { projectId, graphId } = context.params;
  const lastEventId =
    request.headers.get('last-event-id') || request.nextUrl.searchParams.get('since_version') || '0';

  const target = `${backendUrl.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(graphId)}/events?since_version=${encodeURIComponent(lastEventId)}`;

  const upstream = await fetch(target, {
    headers: {
      Accept: 'text/event-stream',
      'Last-Event-ID': lastEventId,
    },
    cache: 'no-store',
    signal: request.signal,
  });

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
