import type { Metadata } from 'next';
import { ArchiveDayScreen } from '@/components/ArchiveScreens';

export const metadata: Metadata = { title: 'Archives · STELLAR' };

export default async function ArchiveDayPage({ params }: { params: Promise<{ day: string }> }) {
  const { day } = await params;
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <ArchiveDayScreen day={day} />
    </main>
  );
}
