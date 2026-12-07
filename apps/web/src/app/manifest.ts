import type { MetadataRoute } from 'next';

/** Application installable (PWA). Pas de notification push. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'STELLAR · Le jeu des réponses rares',
    short_name: 'STELLAR',
    description:
      'Chaque jour, 21 questions de culture générale : trouve les réponses que personne ne donne et envoie ta fusée jusqu’à Voyager 1.',
    lang: 'fr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#141033',
    theme_color: '#141033',
    categories: ['games', 'education'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
