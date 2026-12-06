import type { Metadata } from 'next';
import { LegalPage } from '@/components/LegalPage';
import { VIRTUAL_NOTICE } from '@/lib/legal';

export const metadata: Metadata = { title: 'Comment jouer · STELLAR' };

/** Règles complètes. Les chiffres (paliers, bonus, distances) sont ajoutés avec chaque phase et testés. */
export default function CommentJouer() {
  return (
    <LegalPage title="Comment jouer" updated="6 décembre 2026">
      <h2>La partie du jour</h2>
      <p>
        Chaque jour à minuit, heure de Paris, une nouvelle partie décolle : la même pour tout le
        monde. Elle compte trois manches de sept questions, chacune avec ses propres questions.
        Elles s’ouvrent l’une après l’autre et chacune ne se joue qu’une fois. Seule ta meilleure
        manche compte pour le classement du jour. Une manche commencée juste avant minuit peut se
        finir pendant trois minutes ; ensuite, les questions restantes comptent comme sans réponse.
      </p>
      <h2>Une question, 20 secondes</h2>
      <p>
        Chaque question est du type « Cite un… ». Tu as 20 secondes, sur ordinateur comme sur
        téléphone, mesurées par le serveur. Le chrono se met en pause pendant que ta réponse est
        vérifiée. Une question sans réponse vaut zéro ; une réponse fausse ne te fait rien perdre.
      </p>
      <p>
        Si ta réponse n’est pas dans notre liste, tu peux réessayer tant qu’il reste du temps, six
        fois au plus par question. Tu peux aussi passer la question. Entre deux questions, le chrono
        est arrêté : prends le temps de lire l’anecdote.
      </p>
      <p>
        Les fautes de frappe, les accents, les majuscules, les pluriels et les articles sont
        tolérés. Pour une personne, le nom de famille seul suffit s’il n’y a pas d’ambiguïté.
      </p>
      <h2>« Je conteste »</h2>
      <p>
        Ta réponse était juste mais n’a pas été reconnue ? Après la question, appuie sur « Je
        conteste ». Un administrateur la relit. Si elle est acceptée, elle compte pour toi (pour les
        manches du jour et de la veille) et pour tous les joueurs suivants. Dix contestations au
        plus par jour.
      </p>
      <h2>Plus c’est rare, plus tu vas loin</h2>
      <p>
        Une bonne réponse que tout le monde donne te fait à peine décoller. Une bonne réponse rare
        t’envoie beaucoup plus loin. Ton score se lit comme une distance parcourue depuis la Terre.
      </p>
      <h2>Rien à gagner, rien à payer</h2>
      <p>{VIRTUAL_NOTICE}</p>
    </LegalPage>
  );
}
