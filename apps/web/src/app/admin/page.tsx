import type { Metadata } from 'next';
import { AdminScreen } from '@/components/AdminScreen';

export const metadata: Metadata = {
  title: 'Administration · STELLAR',
  robots: { index: false, follow: false },
};

export default function Admin() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6">
      <h1 className="text-4xl">Administration</h1>
      <AdminScreen />
    </main>
  );
}
