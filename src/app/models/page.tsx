import type { Metadata } from 'next';
import { ModelsDirectory } from '@/components/ModelsDirectory';

export const metadata: Metadata = { title: 'AI models & tools, 1958 to today' };

export default function ModelsPage() {
  return <ModelsDirectory />;
}
