import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Hors ligne · STELLAR' };

export default function HorsLigne() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">Hors ligne</h1>
      <section className="card flex flex-col gap-3 p-5">
        <p>
          Pas de réseau pour l’instant. STELLAR se joue en ligne : le chrono et les réponses sont
          vérifiés par le serveur. Ta partie t’attend, reviens dès que la connexion est rétablie.
        </p>
      </section>
    </main>
  );
}
