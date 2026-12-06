import type { Metadata } from 'next';
import { LegalPage } from '@/components/LegalPage';
import { CONTACT_EMAIL } from '@/lib/legal';

export const metadata: Metadata = { title: 'Confidentialité · STELLAR' };

export default function Confidentialite() {
  return (
    <LegalPage title="Confidentialité" updated="6 décembre 2026">
      <p>
        STELLAR collecte le strict nécessaire pour fonctionner. Ni e-mail, ni nom, ni date de
        naissance, ni donnée d’identité. Pas de publicité, pas de mesure d’audience, pas de traceur
        tiers : tout est servi depuis ce site.
      </p>

      <h2>Responsable du traitement</h2>
      <p>
        Gabin LESCOAT — <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <h2>Ce qui est collecté, pourquoi, combien de temps</h2>
      <ul>
        <li>
          <b>Ton compte</b> : un pseudo (tiré au hasard si tu n’en choisis pas) et, avec un profil
          glsc.fr, l’identifiant de ce profil. Pour faire fonctionner le jeu (exécution du service).
          Conservé jusqu’à la suppression du compte.
        </li>
        <li>
          <b>Ta progression</b> : parties jouées, réponses données, scores, série de jours, quêtes,
          succès, collection, crédits et apparences, ligues et duels. Pour le jeu, la rareté des
          réponses et les classements. Conservée avec le compte. Les réponses servent aussi à
          calculer la rareté pour tout le monde : une fois comptées, elles restent dans les
          statistiques du jour, sans aucun lien avec toi.
        </li>
        <li>
          <b>Contestations</b> : la réponse contestée et la question, pour que l’administrateur la
          relise. Effacées au bout de 90 jours. Les textes que tu tapes pendant une question (y
          compris les réponses refusées) servent à la modération et sont effacés au bout de 120
          jours.
        </li>
        <li>
          <b>Journaux techniques</b> du serveur (adresse IP, page demandée, date) : pour la sécurité
          et le dépannage. Effacés automatiquement par rotation. Les limites anti-abus comptent les
          requêtes par adresse IP pendant au plus une heure, en mémoire.
        </li>
        <li>
          <b>Compte sans profil</b> : il n’existe que dans ce navigateur. S’il n’est plus utilisé
          depuis 45 jours et que sa session a expiré, il n’est plus accessible ; il est supprimé
          automatiquement.
        </li>
      </ul>

      <h2>Cookies et stockage</h2>
      <p>
        Uniquement des cookies indispensables, qui ne demandent donc pas de consentement : la
        session de jeu (<code>stellar_sid</code>, 30 jours, prolongée à chaque visite) et, si tu en
        as un, le cookie de ton profil des jeux de glsc.fr (<code>glsc_sid</code>), transmis tel
        quel au service des profils de glsc.fr pour te reconnaître : STELLAR ne le lit jamais
        lui-même. Quelques préférences d’affichage restent dans ton navigateur.
      </p>

      <h2>Destinataires</h2>
      <p>
        Personne d’autre que l’éditeur. Ton pseudo est visible des autres joueurs (classements,
        ligues, duels). Tes réponses ne sont jamais affichées avec ton pseudo : les archives ne
        montrent que les réponses les plus données par l’ensemble des joueurs. Avec un profil
        glsc.fr, tes résultats apparaissent aussi sur{' '}
        <a href="https://games.glsc.fr">games.glsc.fr</a>, du même éditeur : pour chaque partie du
        jour et chaque duel, la date, ton score et ton rang. Jamais pour un compte sans profil ni
        pour une partie hors classement. Les données sont hébergées en Allemagne (IONOS), dans
        l’Union européenne.
      </p>

      <h2>Ouvert à tous</h2>
      <p>
        STELLAR est ouvert à tous les âges et ses contenus sont tous publics. Comme aucune donnée
        d’identité n’est demandée, rien ne change selon l’âge ; si tu as moins de 15 ans, parles-en
        quand même à tes parents.
      </p>

      <h2>Tes droits</h2>
      <ul>
        <li>
          <b>Accès et portabilité</b> : « Mon carnet de bord » → « Télécharger mes données »
          (fichier JSON).
        </li>
        <li>
          <b>Rectification</b> : ton pseudo se change dans « Mon carnet de bord » (pour un profil
          glsc.fr, sur games.glsc.fr).
        </li>
        <li>
          <b>Effacement</b> : « Mon carnet de bord » → « Supprimer mon compte ». Tout ce qui te
          concerne est effacé, y compris ce qui n’a pas encore été transmis à games.glsc.fr.
        </li>
        <li>
          <b>Opposition, limitation, question</b> :{' '}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>, réponse sous un mois. Tu peux
          aussi saisir la <a href="https://www.cnil.fr/fr/plaintes">CNIL</a>.
        </li>
      </ul>
    </LegalPage>
  );
}
