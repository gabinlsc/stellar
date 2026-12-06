import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/LegalPage';
import { CONTACT_EMAIL, VIRTUAL_NOTICE } from '@/lib/legal';

export const metadata: Metadata = { title: 'Conditions d’utilisation · STELLAR' };

export default function Cgu() {
  return (
    <LegalPage title="Conditions d’utilisation" updated="6 décembre 2026">
      <h2>Le service</h2>
      <p>
        STELLAR (https://stellar.glsc.fr) est un jeu quotidien de culture générale, gratuit, ouvert
        à tous et aux contenus tous publics. On y joue sans compte ; un profil des jeux de glsc.fr
        permet en plus de synchroniser sa progression entre appareils et d’entrer dans les
        classements.
      </p>
      <h2>Rien à gagner, rien à payer</h2>
      <p>{VIRTUAL_NOTICE}</p>
      <p>
        Le classement, les rangs, les succès et la collection n’ouvrent droit à aucune contrepartie,
        de quelque nature que ce soit.
      </p>
      <h2>Réponses, rareté et classements</h2>
      <p>
        Les listes de réponses acceptées, la rareté et les scores sont calculés de bonne foi et
        peuvent contenir des erreurs. Une réponse refusée peut être contestée avec le bouton « Je
        conteste » : si elle est acceptée, le recalcul de la nuit corrige les scores. Le classement
        du jour devient définitif après ce recalcul. Une erreur de liste, de rareté ou de classement
        n’ouvre droit à aucune réclamation ni compensation.
      </p>
      <h2>Fair-play</h2>
      <ul>
        <li>
          Une seule partie classée par manche et par joueur. Les archives et le mode sans fin se
          jouent hors classement.
        </li>
        <li>
          Interdit : modifier le jeu ou ses requêtes, automatiser ses réponses, multiplier les
          comptes pour fausser la rareté ou les classements, contourner les limites.
        </li>
        <li>
          Pseudos : rien d’injurieux, de haineux, de discriminatoire, de sexuel ou de violent, pas
          d’usurpation d’identité, aucune donnée personnelle (nom complet, adresse, téléphone…).
        </li>
      </ul>
      <p>
        En cas de manquement, les scores concernés peuvent être retirés et le pseudo masqué ou le
        compte supprimé, sans préavis.
      </p>
      <h2>Disponibilité</h2>
      <p>
        Le jeu est fourni tel quel, sans garantie de disponibilité. Une partie interrompue par une
        panne peut être annulée.
      </p>
      <h2>Données personnelles</h2>
      <p>
        Voir la <Link href="/confidentialite">politique de confidentialité</Link> et les{' '}
        <Link href="/mentions-legales">mentions légales</Link>.
      </p>
      <h2>Contact et droit applicable</h2>
      <p>
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Ces conditions sont soumises au
        droit français.
      </p>
    </LegalPage>
  );
}
