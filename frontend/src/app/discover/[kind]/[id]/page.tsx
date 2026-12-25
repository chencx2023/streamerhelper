import { notFound } from 'next/navigation';
import { DetailPage } from '@/components/v31/Discover';
import { EXAMPLE } from '@/lib/v31/types';

export default function SignalPage({ params }: { params: { kind: string; id: string } }) {
  if (!EXAMPLE) notFound();
  return <DetailPage {...params}/>;
}
