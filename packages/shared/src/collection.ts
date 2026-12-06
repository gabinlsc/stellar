import type { LifetimeStats } from './progress';
import { tierRank } from './progress';
import { TIERS, ZONES, type Tier } from './scoring';

/**
 * Collection à débloquer : astres, sondes, constellations, phénomènes. Chaque fiche porte une anecdote vraie et
 * vérifiable (source citée) et se débloque en jouant.
 */

export type CardKind = 'astre' | 'sonde' | 'constellation' | 'phenomene';

export interface CardDef {
  id: string;
  kind: CardKind;
  name: string;
  fact: string;
  source: { title: string; url: string };
  /** Comment la débloquer (affiché tant qu'elle est verrouillée). */
  unlock: string;
  check: (s: LifetimeStats) => boolean;
}

export const CARD_KINDS: Record<CardKind, string> = {
  astre: 'Astres',
  sonde: 'Sondes et télescopes',
  constellation: 'Constellations',
  phenomene: 'Phénomènes',
};

const zone = (id: string) => ZONES.find((z) => z.id === id)!;
const reach = (id: string) => (s: LifetimeStats) => s.bestScore >= zone(id).score;
const tierAtLeast = (tier: Tier) => (s: LifetimeStats) =>
  TIERS.some((t) => tierRank(t.id) >= tierRank(tier) && (s.tiers[t.id] ?? 0) > 0);
const wiki = (title: string, page: string) => ({
  title: `${title} — Wikipédia`,
  url: `https://fr.wikipedia.org/wiki/${page}`,
});

export const CARDS: readonly CardDef[] = [
  {
    id: 'soleil',
    kind: 'astre',
    name: 'Soleil',
    fact: 'Le Soleil concentre à lui seul environ 99,8 % de la masse du Système solaire.',
    source: wiki('Soleil', 'Soleil'),
    unlock: 'Termine ta première manche.',
    check: (s) => s.rounds >= 1,
  },
  {
    id: 'lune',
    kind: 'astre',
    name: 'Lune',
    fact: 'La Lune s’éloigne de la Terre d’environ 3,8 cm chaque année.',
    source: wiki('Lune', 'Lune'),
    unlock: 'Atteins la Lune dans une manche.',
    check: reach('lune'),
  },
  {
    id: 'mars',
    kind: 'astre',
    name: 'Mars',
    fact: 'Olympus Mons, sur Mars, est le plus haut volcan connu du Système solaire.',
    source: wiki('Olympus Mons', 'Olympus_Mons'),
    unlock: 'Atteins Mars dans une manche.',
    check: reach('mars'),
  },
  {
    id: 'ceres',
    kind: 'astre',
    name: 'Cérès',
    fact: 'Cérès, le plus gros objet de la ceinture d’astéroïdes, est classée planète naine depuis 2006.',
    source: wiki('Cérès', 'C%C3%A9r%C3%A8s_(plan%C3%A8te_naine)'),
    unlock: 'Atteins la ceinture d’astéroïdes.',
    check: reach('asteroides'),
  },
  {
    id: 'jupiter',
    kind: 'astre',
    name: 'Jupiter',
    fact: 'La Grande Tache rouge de Jupiter est un anticyclone plus large que la Terre.',
    source: wiki('Grande Tache rouge', 'Grande_Tache_rouge'),
    unlock: 'Atteins Jupiter dans une manche.',
    check: reach('jupiter'),
  },
  {
    id: 'saturne',
    kind: 'astre',
    name: 'Saturne',
    fact: 'La densité moyenne de Saturne est inférieure à celle de l’eau.',
    source: wiki('Saturne', 'Saturne_(plan%C3%A8te)'),
    unlock: 'Atteins Saturne dans une manche.',
    check: reach('saturne'),
  },
  {
    id: 'uranus',
    kind: 'astre',
    name: 'Uranus',
    fact: 'Uranus tourne presque couchée sur le côté : son axe est incliné d’environ 98 degrés.',
    source: wiki('Uranus', 'Uranus_(plan%C3%A8te)'),
    unlock: 'Atteins Uranus dans une manche.',
    check: reach('uranus'),
  },
  {
    id: 'neptune',
    kind: 'astre',
    name: 'Neptune',
    fact: 'Neptune a été découverte en 1846 à l’endroit prédit par les calculs d’Urbain Le Verrier.',
    source: wiki('Neptune', 'Neptune_(plan%C3%A8te)'),
    unlock: 'Atteins Neptune dans une manche.',
    check: reach('neptune'),
  },
  {
    id: 'pluton',
    kind: 'astre',
    name: 'Pluton',
    fact: 'Découverte en 1930, Pluton a été reclassée planète naine en 2006.',
    source: wiki('Pluton', 'Pluton_(plan%C3%A8te_naine)'),
    unlock: 'Atteins Pluton dans une manche.',
    check: reach('pluton'),
  },
  {
    id: 'iss',
    kind: 'sonde',
    name: 'Station spatiale internationale',
    fact: 'La Station spatiale internationale fait le tour de la Terre en environ 90 minutes.',
    source: wiki('Station spatiale internationale', 'Station_spatiale_internationale'),
    unlock: 'Atteins l’orbite basse dans une manche.',
    check: reach('iss'),
  },
  {
    id: 'spoutnik',
    kind: 'sonde',
    name: 'Spoutnik 1',
    fact: 'Lancé le 4 octobre 1957, Spoutnik 1 fut le premier satellite artificiel de la Terre.',
    source: wiki('Spoutnik 1', 'Spoutnik_1'),
    unlock: 'Termine 10 manches classées.',
    check: (s) => s.rounds >= 10,
  },
  {
    id: 'hubble',
    kind: 'sonde',
    name: 'Télescope spatial Hubble',
    fact: 'Le télescope spatial Hubble a été placé en orbite en 1990.',
    source: wiki('Télescope spatial Hubble', 'T%C3%A9lescope_spatial_Hubble'),
    unlock: 'Fais un sans-faute : 7 bonnes réponses sur 7.',
    check: (s) => s.perfectRounds >= 1,
  },
  {
    id: 'webb',
    kind: 'sonde',
    name: 'Télescope spatial James-Webb',
    fact: 'Le télescope James-Webb, lancé en 2021 depuis Kourou, observe surtout dans l’infrarouge.',
    source: wiki('Télescope spatial James-Webb', 'T%C3%A9lescope_spatial_James-Webb'),
    unlock: 'Donne une réponse Supernova ou plus rare.',
    check: tierAtLeast('supernova'),
  },
  {
    id: 'rosetta',
    kind: 'sonde',
    name: 'Rosetta',
    fact: 'En 2014, la sonde Rosetta a déposé l’atterrisseur Philae sur une comète.',
    source: wiki('Rosetta', 'Rosetta_(sonde_spatiale)'),
    unlock: 'Donne une réponse Comète ou plus rare.',
    check: tierAtLeast('comete'),
  },
  {
    id: 'new-horizons',
    kind: 'sonde',
    name: 'New Horizons',
    fact: 'La sonde New Horizons a survolé Pluton en juillet 2015.',
    source: wiki('New Horizons', 'New_Horizons'),
    unlock: 'Joue 7 jours différents.',
    check: (s) => s.days >= 7,
  },
  {
    id: 'voyager-1',
    kind: 'sonde',
    name: 'Voyager 1',
    fact: 'Voyager 1 emporte un disque en or avec des sons et des images de la Terre.',
    source: wiki('Voyager Golden Record', 'Voyager_Golden_Record'),
    unlock: 'Rejoins Voyager 1 : une manche parfaite.',
    check: reach('voyager'),
  },
  {
    id: 'grande-ourse',
    kind: 'constellation',
    name: 'Grande Ourse',
    fact: 'La « Grande Casserole » n’est pas une constellation : c’est un astérisme de sept étoiles de la Grande Ourse.',
    source: wiki('Grande Ourse', 'Grande_Ourse'),
    unlock: 'Joue 3 jours différents.',
    check: (s) => s.days >= 3,
  },
  {
    id: 'orion',
    kind: 'constellation',
    name: 'Orion',
    fact: 'Bételgeuse, l’épaule d’Orion, est une supergéante rouge.',
    source: wiki('Bételgeuse', 'B%C3%A9telgeuse'),
    unlock: 'Joue 14 jours différents.',
    check: (s) => s.days >= 14,
  },
  {
    id: 'cassiopee',
    kind: 'constellation',
    name: 'Cassiopée',
    fact: 'Les cinq étoiles les plus brillantes de Cassiopée dessinent un W bien reconnaissable.',
    source: wiki('Cassiopée', 'Cassiop%C3%A9e_(constellation)'),
    unlock: 'Joue 30 jours différents.',
    check: (s) => s.days >= 30,
  },
  {
    id: 'croix-du-sud',
    kind: 'constellation',
    name: 'Croix du Sud',
    fact: 'La Croix du Sud figure sur les drapeaux de l’Australie et de la Nouvelle-Zélande.',
    source: wiki('Croix du Sud', 'Croix_du_Sud'),
    unlock: 'Termine 100 manches classées.',
    check: (s) => s.rounds >= 100,
  },
  {
    id: 'halley',
    kind: 'phenomene',
    name: 'Comète de Halley',
    fact: 'La comète de Halley repasse près du Soleil environ tous les 76 ans.',
    source: wiki('Comète de Halley', '1P/Halley'),
    unlock: 'Atteins la Lune dans une manche.',
    check: reach('lune'),
  },
  {
    id: 'nebuleuse-orion',
    kind: 'phenomene',
    name: 'Nébuleuse d’Orion',
    fact: 'La nébuleuse d’Orion est visible à l’œil nu par une nuit noire, sous la ceinture d’Orion.',
    source: wiki('Nébuleuse d’Orion', 'N%C3%A9buleuse_d%27Orion'),
    unlock: 'Donne une réponse Nébuleuse ou plus rare.',
    check: tierAtLeast('nebuleuse'),
  },
  {
    id: 'pulsar',
    kind: 'phenomene',
    name: 'Pulsar',
    fact: 'Le premier pulsar a été découvert en 1967 par l’astrophysicienne Jocelyn Bell.',
    source: wiki('Pulsar', 'Pulsar'),
    unlock: 'Donne une réponse Pulsar ou plus rare.',
    check: tierAtLeast('pulsar'),
  },
  {
    id: 'supernova',
    kind: 'phenomene',
    name: 'Supernova de 1054',
    fact: 'Observée par des astronomes chinois en 1054, cette supernova a laissé la nébuleuse du Crabe.',
    source: wiki('SN 1054', 'SN_1054'),
    unlock: 'Donne une réponse Supernova ou plus rare.',
    check: tierAtLeast('supernova'),
  },
  {
    id: 'trou-noir',
    kind: 'phenomene',
    name: 'Trou noir',
    fact: 'La première image d’un trou noir, celui de la galaxie M87, a été publiée en 2019.',
    source: wiki('M87*', 'M87*'),
    unlock: 'Donne une réponse Trou noir.',
    check: tierAtLeast('trou-noir'),
  },
  {
    id: 'wow',
    kind: 'phenomene',
    name: 'Signal Wow!',
    fact: 'Le 15 août 1977, le radiotélescope Big Ear a capté un signal intense de 72 secondes, jamais réentendu.',
    source: wiki('Signal Wow!', 'Signal_Wow!'),
    unlock: 'Un secret bien gardé…',
    check: (s) => (s.tiers.wow ?? 0) > 0,
  },
  {
    id: 'aurore',
    kind: 'phenomene',
    name: 'Aurore polaire',
    fact: 'Les aurores polaires naissent des particules du vent solaire guidées par le champ magnétique terrestre.',
    source: wiki('Aurore polaire', 'Aurore_polaire'),
    unlock: 'Réussis un événement spatial.',
    check: (s) => s.eventsWon >= 1,
  },
  {
    id: 'eclipse',
    kind: 'phenomene',
    name: 'Éclipse totale',
    fact: 'Le Soleil est environ 400 fois plus grand que la Lune, mais aussi environ 400 fois plus loin : d’où les éclipses totales.',
    source: wiki('Éclipse solaire', '%C3%89clipse_solaire'),
    unlock: 'Valide 5 réponses dans les 3 dernières secondes.',
    check: (s) => s.lastSecond >= 5,
  },
  {
    id: 'etoiles-filantes',
    kind: 'phenomene',
    name: 'Étoiles filantes',
    fact: 'Une étoile filante est une poussière, souvent plus petite qu’un grain de sable, qui brûle dans l’atmosphère.',
    source: wiki('Météore', 'M%C3%A9t%C3%A9ore'),
    unlock: 'Enchaîne 3 réponses rares d’affilée.',
    check: (s) => s.bestRareRun >= 3,
  },
  {
    id: 'heliopause',
    kind: 'phenomene',
    name: 'Héliopause',
    fact: 'Voyager 1 a franchi l’héliopause, la frontière du vent solaire, en 2012.',
    source: wiki('Héliopause', 'H%C3%A9liopause'),
    unlock: 'Franchis l’héliopause dans une manche.',
    check: reach('heliopause'),
  },
];

export const cardsUnlocked = (s: LifetimeStats): string[] =>
  CARDS.filter((c) => c.check(s)).map((c) => c.id);
