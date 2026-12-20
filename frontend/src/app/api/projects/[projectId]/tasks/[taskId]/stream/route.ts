import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: { projectId: string; taskId: string } }
) {
  const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000';
  const { projectId, taskId } = context.params;
  const lastEventId = request.headers.get('last-event-id') || request.nextUrl.searchParams.get('last_event_id') || '0';

  const upstream = await fetch(
    `${backendUrl}/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/stream?last_event_id=${encodeURIComponent(lastEventId)}`,
    {
      headers: {
        Accept: 'text/event-stream',
        'Last-Event-ID': lastEventId,
      },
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
    },
  });
}
