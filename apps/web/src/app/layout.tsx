import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ServiceWorker } from '@/components/ServiceWorker';
import { Shell } from '@/components/Shell';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://stellar.glsc.fr'),
  title: 'Stellar · glsc.fr',
  description:
    'Le jeu quotidien de culture générale de glsc.fr : plus ta réponse est rare, plus ta fusée va loin. Gratuit, sans publicité, sans compte.',
  applicationName: 'Stellar',
  icons: {
    icon: [{ url: '/favicon.svg?v=2', type: 'image/svg+xml' }],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'Stellar', statusBarStyle: 'black-translucent' },
  openGraph: {
    title: 'Stellar · plus ta réponse est rare, plus tu vas loin',
    description:
      'Sept questions par manche, trois manches par jour, une fusée à envoyer vers Voyager 1.',
    url: 'https://stellar.glsc.fr',
    siteName: 'Stellar',
    locale: 'fr_FR',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#86c2b8',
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
