import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ServiceWorker } from '@/components/ServiceWorker';
import { Shell } from '@/components/Shell';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://stellar.glsc.fr'),
  title: 'STELLAR · glsc.fr',
  description:
    'Le jeu quotidien de culture générale de glsc.fr : plus ta réponse est rare, plus ta fusée va loin. Gratuit, sans publicité, sans compte.',
  applicationName: 'STELLAR',
  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'STELLAR', statusBarStyle: 'black-translucent' },
  openGraph: {
    title: 'STELLAR · plus ta réponse est rare, plus tu vas loin',
    description:
      'Sept questions par manche, trois manches par jour, une fusée à envoyer vers Voyager 1.',
    url: 'https://stellar.glsc.fr',
    siteName: 'STELLAR',
    locale: 'fr_FR',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#141033',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <Shell>{children}</Shell>
        <ServiceWorker />
      </body>
    </html>
  );
}
