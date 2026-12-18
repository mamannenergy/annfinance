import type { Metadata } from 'next';
import { NewsTerminal } from '@/components/NewsTerminal';

export const metadata: Metadata = { title: 'AI news terminal' };

export default function NewsPage() {
  return <NewsTerminal />;
}
