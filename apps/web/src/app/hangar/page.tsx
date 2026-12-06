import type { Metadata } from 'next';
import { HangarScreen } from '@/components/HangarScreen';

export const metadata: Metadata = { title: 'Hangar · STELLAR' };

export default function Hangar() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">Hangar</h1>
      <HangarScreen />
    </main>
  );
}
