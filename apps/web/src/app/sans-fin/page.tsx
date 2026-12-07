import type { Metadata } from 'next';
import { EndlessScreen } from '@/components/EndlessScreen';

export const metadata: Metadata = { title: 'Mode sans fin · STELLAR' };

export default function SansFin() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">Mode sans fin</h1>
      <EndlessScreen />
    </main>
  );
}
