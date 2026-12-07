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
        t’envoie beaucoup plus loin. La rareté, c’est la part des autres joueurs du jour qui ont
        donné la même réponse. Au début de la journée, on part d’une estimation écrite avec la
        question ; plus il y a de joueurs, plus leurs vraies réponses comptent.
      </p>
      <p>Six niveaux, du plus courant au plus rare :</p>
      <ul>
        <li>
          <strong>Satellite</strong> : au moins 20 % des joueurs ;
        </li>
        <li>
          <strong>Comète</strong> : de 8 à 20 % ;
        </li>
        <li>
          <strong>Nébuleuse</strong> : de 3 à 8 % ;
        </li>
        <li>
          <strong>Pulsar</strong> : de 1 à 3 % ;
        </li>
        <li>
          <strong>Supernova</strong> : de 0,3 à 1 % ;
        </li>
        <li>
          <strong>Trou noir</strong> : moins de 0,3 %.
        </li>
      </ul>
      <p>Et un palier secret, pour les réponses vraiment uniques. À toi de le trouver.</p>
      <h2>Les bonus</h2>
      <ul>
        <li>
          <strong>Série</strong> : à partir de deux réponses rares d’affilée (Pulsar ou plus rare),
          +5 % par réponse rare de plus, jusqu’à +25 %.
        </li>
        <li>
          <strong>Dernière seconde</strong> : +10 % sur une réponse validée dans les 3 dernières
          secondes.
        </li>
        <li>
          <strong>Sans-faute</strong> : +5 % pour 7 bonnes réponses sur 7.
        </li>
        <li>
          <strong>Chasseur de raretés</strong> : +10 % pour au moins 5 réponses rares dans la
          manche.
        </li>
        <li>
          <strong>Événement spatial</strong> : une fois bien lancé, une pluie d’astéroïdes ou une
          tempête solaire peut survenir entre deux questions. Une question rapide en vrai ou faux ou
          à choix multiple, 10 secondes : la bonne réponse te donne un bonus de distance.
        </li>
      </ul>
      <h2>Ta distance</h2>
      <p>
        Ton score, en points, se lit comme une distance parcourue depuis la Terre : atmosphère,
        orbite basse (ISS), orbite géostationnaire, Lune, Mars, ceinture d’astéroïdes, Jupiter,
        Saturne, Uranus, Neptune, Pluton, héliopause… Une manche parfaite rejoint Voyager 1, à 25
        milliards de kilomètres. Seule ta meilleure manche du jour compte.
      </p>
      <p>
        Pendant la journée, ta distance est une estimation qui bouge avec les réponses des autres.
        Chaque nuit, après minuit, tout est recalculé avec toutes les réponses du jour : c’est ce
        calcul qui fixe le classement définitif.
      </p>
      <h2>Classements, ligues et quêtes</h2>
      <p>
        Avec un profil glsc.fr, ta meilleure manche du jour entre au classement du jour, de la
        semaine et du mois. Chaque mois est une saison : le podium reste au palmarès. Crée une ligue
        privée et partage son code à 6 caractères pour te mesurer à tes amis.
      </p>
      <p>
        Trois quêtes du jour, les mêmes pour tout le monde, et des succès à débloquer rapportent des
        crédits virtuels. Ils servent seulement à changer l’apparence de ton vaisseau, dans le
        hangar.
      </p>
      <h2>Les duels</h2>
      <p>
        Défie un ami avec un lien, ou laisse le hasard te trouver un adversaire : vous jouez une
        manche du jour en même temps, 7 questions de 20 secondes. Une réponse rare rapporte autant
        de points que dans la partie du jour, et jusqu’à 50 % de plus si elle est donnée vite. Les
        réponses de ton adversaire ne s’affichent qu’à la fin de chaque question.
      </p>
      <p>
        Une coupure ? Le duel continue sans toi et tu le reprends en rouvrant la page. Abandonner
        donne la victoire à l’autre. Les duels ne comptent pas pour le classement du jour et ne
        rapportent aucun crédit : c’est pour la gloire.
      </p>
      <h2>Archives et mode sans fin</h2>
      <p>
        Après minuit, la partie de la veille entre dans les archives : ses questions, ses anecdotes
        et les réponses les plus données. Les réponses rares, elles, restent secrètes. Chaque manche
        des archives se rejoue hors classement, sans effet sur ta journée ni sur tes crédits.
      </p>
      <p>
        Le mode sans fin enchaîne des questions des parties passées, tirées au hasard, tant qu’il te
        reste des vies : trois en tout, une perdue à chaque question sans bonne réponse.
      </p>
      <h2>Rien à gagner, rien à payer</h2>
      <p>{VIRTUAL_NOTICE}</p>
    </LegalPage>
  );
}
