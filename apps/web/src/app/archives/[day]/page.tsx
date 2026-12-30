import type { Metadata } from 'next';
import { ArchiveDayScreen } from '@/components/ArchiveScreens';

export const metadata: Metadata = { title: 'Archives · Stellar' };

export default async function ArchiveDayPage({ params }: { params: Promise<{ day: string }> }) {
  const { day } = await params;
  return (
    <main>
      <ArchiveDayScreen day={day} />
    </main>
  );
}
