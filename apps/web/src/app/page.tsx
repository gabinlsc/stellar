import { HomeHero } from '@/components/HomeHero';
import { VIRTUAL_NOTICE } from '@/lib/legal';

const STEPS = [
  {
    n: '1',
    title: 'Une question, 20 secondes',
    text: '« Cite un fruit », « Cite un pays d’Afrique »… Tu tapes ce qui te vient. Les fautes de frappe passent.',
    tone: 'bg-sky',
  },
  {
    n: '2',
    title: 'Plus c’est rare, plus tu vas loin',
    text: 'Une réponse que tout le monde donne te fait à peine quitter l’atmosphère. Une réponse que personne n’a osée t’envoie vers Saturne.',
    tone: 'bg-lilac',
  },
  {
    n: '3',
    title: 'Trois manches, la meilleure compte',
    text: 'Une nouvelle partie chaque jour à minuit, heure de Paris, la même pour tout le monde.',
    tone: 'bg-mint',
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-6">
      <div className="grid items-start gap-6 md:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col gap-4">
          <h1 className="text-4xl leading-tight sm:text-5xl">
            Plus ta réponse est rare, <span className="hl-night">plus tu vas loin</span>
          </h1>
          <p className="text-lg font-medium">
            Le jeu quotidien de culture générale où l’on voyage dans l’espace. Sept questions, une
            fusée, et l’objectif de rattraper Voyager 1.
          </p>
          <p className="card-sm bg-banana p-3 text-sm font-bold">{VIRTUAL_NOTICE}</p>
        </div>
        <HomeHero />
      </div>
      <section aria-labelledby="steps" className="flex flex-col gap-4">
        <h2 id="steps" className="text-3xl">
          Le principe
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="card flex flex-col gap-2 p-4">
              <span
                aria-hidden
                className={`grid h-10 w-10 place-items-center rounded-full border-3 border-ink font-display text-xl font-bold ${s.tone}`}
              >
                {s.n}
              </span>
              <h3 className="text-xl">{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
