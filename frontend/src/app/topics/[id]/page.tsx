import { notFound } from 'next/navigation';
import { EXAMPLE } from '@/lib/v31/types';
import { Workshop } from '@/components/v31/Workshop';

export default function TopicPage({ params }: { params: { id: string } }) {
  if (!EXAMPLE) notFound();
  return <Workshop key={params.id}/>;
}
