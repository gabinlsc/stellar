import type { Metadata } from 'next';
import { HangarScreen } from '@/components/HangarScreen';

export const metadata: Metadata = { title: 'Hangar · Stellar' };

export default function Hangar() {
  return (
    <main>
      <HangarScreen />
    </main>
  );
}
