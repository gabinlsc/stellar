import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/LegalPage';
import { CONTACT_EMAIL } from '@/lib/legal';

export const metadata: Metadata = { title: 'Mentions légales · STELLAR' };

export default function MentionsLegales() {
  return (
    <LegalPage title="Mentions légales" updated="6 décembre 2026">
      <h2>Éditeur</h2>
      <p>
        STELLAR est un jeu gratuit, sans publicité ni achat, édité à titre personnel par Gabin
        LESCOAT. Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Directeur de la
        publication : Gabin LESCOAT.
      </p>
      <h2>Hébergement</h2>
      <p>IONOS SE, Elgendorfer Str. 57, 56410 Montabaur, Allemagne — www.ionos.fr.</p>
      <h2>Nature du service : ni jeu d’argent, ni jeu-concours, ni loterie</h2>
      <p>
        STELLAR est un jeu de culture générale gratuit. Aucune somme n’est demandée pour jouer, rien
        ne s’achète, et aucun lot ni prix réel n’est jamais offert. Les crédits et les apparences de
        vaisseau sont 100 % virtuels : ils ne peuvent être ni achetés, ni vendus, ni échangés contre
        de l’argent, un bien ou un service, ni transférés entre joueurs, et n’ont aucune valeur. Le
        service ne constitue donc ni un jeu d’argent et de hasard (article L. 320-1 du code de la
        sécurité intérieure), ni une loterie, ni un jeu-concours.
      </p>
      <h2>Contenu du jeu</h2>
      <p>
        Les questions, les listes de réponses, les anecdotes et les textes du jeu sont écrits pour
        STELLAR. Ils sont préparés avec soin et vérifiés, mais une erreur reste possible :
        signale-la avec le bouton « Je conteste » ou à{' '}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Le mécanisme du jeu (réponse libre,
        plus une réponse est rare plus elle rapporte) est un principe de jeu ; il s’inspire de jeux
        quotidiens existants, sans en reprendre ni les textes, ni les visuels, ni les questions.
      </p>
      <h2>Crédits</h2>
      <ul>
        <li>Polices Fredoka et Space Grotesk : SIL Open Font License, servies depuis ce site.</li>
        <li>Icônes : Lucide, licence ISC.</li>
        <li>Illustrations : dessinées pour STELLAR.</li>
      </ul>
      <h2>Contenus des joueurs</h2>
      <p>
        Le seul texte d’un joueur visible des autres est son pseudo (aucun chat). Un pseudo
        injurieux est refusé automatiquement ; s’il passe le filtre, signale-le à{' '}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> : il sera masqué et le compte pourra
        être supprimé.
      </p>
      <h2>Données personnelles</h2>
      <p>
        Voir la <Link href="/confidentialite">politique de confidentialité</Link>.
      </p>
    </LegalPage>
  );
}
