'use client';

import type { EndlessView } from '@stellar/shared';
import { ENDLESS_LIVES } from '@stellar/shared';
import { useEffect, useState } from 'react';
import {
  ApiError,
  answerEndless,
  enterOnDevice,
  fetchEndless,
  nextEndless,
  passEndless,
  startEndless,
  stopEndless,
} from '@/lib/api';
import { useCountdown } from '@/lib/countdown';
import { toastError } from '@/lib/toast';
import { Rarity, Source } from './Instruments';
import { QuestionConsole } from './QuestionConsole';
import { useStellar } from './StellarProvider';
import { Deck, Warming, Windshield } from './Windshield';

/** Mode sans fin : questions des archives, trois vies, hors classement. */
export function EndlessScreen() {
  const { me, setMe } = useStellar();
  const [run, setRun] = useState<EndlessView | null>(null);
  const [busy, setBusy] = useState(false);

  const act = (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.code === 'too_fast') return;
        toastError(err);
      })
      .finally(() => setBusy(false));
  };

  if (!me) return <Warming />;

  if (!run) {
    return (
      <Deck title="Jusqu’où iras-tu ?" zone="heliopause">
        <p className="lead">
          Des questions des parties passées, au hasard, sans fin. Tu as {ENDLESS_LIVES} vies, et
          chaque question sans bonne réponse en coûte une.
        </p>
        <button
          className="btn btn-go btn-big"
          disabled={busy}
          onClick={() =>
            act(async () => {
              if (!me.user) setMe(await enterOnDevice());
              setRun(await startEndless());
            })
          }
        >
          Commencer
        </button>
        <p className="muted">
          Hors classement : sans effet sur ta journée ni tes crédits. La rareté est estimée
          d’avance.
        </p>
      </Deck>
    );
  }

  const last = run.last;
  return (
    <section aria-labelledby="endless-q" data-playing={run.current ? true : undefined}>
      <Windshield zone="heliopause" size="play">
        <p className="lives" role="img" aria-label={`${run.lives} vie${run.lives > 1 ? 's' : ''}`}>
          {Array.from({ length: ENDLESS_LIVES }, (_, i) => (
            <i key={i} data-on={i < run.lives} />
          ))}
        </p>
        <p className="distance">{run.score} points</p>
        <p>
          {run.found} bonne{run.found > 1 ? 's' : ''} réponse{run.found > 1 ? 's' : ''}, record :{' '}
          {run.best} points
        </p>
      </Windshield>
      <div className="inner console">
        {run.current ? (
          <Question run={run} setRun={setRun} busy={busy} act={act} />
        ) : (
          <div className="outcome">
            {last && (
              <div role="status">
                <p className="muted">{last.prompt}</p>
                <h2 id="endless-q">
                  {last.label ? `${last.label} !` : 'Pas de réponse'}
                  {last.tier && <Rarity tier={last.tier} />}
                </h2>
                {last.label && (
                  <p>
                    <strong>+{last.points} points</strong>
                  </p>
                )}
                {last.lifeLost && (
                  <p>
                    <strong>Une vie en moins.</strong>
                  </p>
                )}
              </div>
            )}
            {run.over ? (
              <>
                <p className="big">
                  Partie terminée : {run.score} points
                  {run.score > 0 && run.score >= run.best ? ', nouveau record !' : ''}
                </p>
                <button
                  className="btn btn-go"
                  disabled={busy}
                  onClick={() => act(async () => setRun(await startEndless()))}
                >
                  Rejouer
                </button>
              </>
            ) : (
              <div className="row">
                <button
                  className="btn btn-go"
                  autoFocus
                  disabled={busy}
                  onClick={() => act(async () => setRun(await nextEndless(run.runId)))}
                >
                  Question suivante
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => act(async () => setRun(await stopEndless(run.runId)))}
                >
                  Arrêter là
                </button>
              </div>
            )}
            {last && (
              <div className="sheet">
                <p>
                  <strong>Le savais-tu ? </strong>
                  {last.anecdote}
                </p>
                <Source source={last.source} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Question({
  run,
  setRun,
  busy,
  act,
}: {
  run: EndlessView;
  setRun: (r: EndlessView) => void;
  busy: boolean;
  act: (fn: () => Promise<void>) => void;
}) {
  const q = run.current!;
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sync, setSync] = useState({ ms: q.remainingMs, key: `${run.runId}:${q.position}` });
  useEffect(() => {
    setSync({ ms: q.remainingMs, key: `${run.runId}:${q.position}` });
    setFeedback(null);
    // Nouvelle question seulement.
  }, [run.runId, q.position]);
  const left = useCountdown(sync.ms, sync.key);
  useEffect(() => {
    if (left > 0) return;
    const t = setTimeout(() => {
      fetchEndless(run.runId).then(setRun).catch(toastError);
    }, 800);
    return () => clearTimeout(t);
  }, [left, run.runId, setRun]);

  return (
    <QuestionConsole
      id="endless-answer"
      headingId="endless-q"
      questionKey={`${run.runId}:${q.position}`}
      theme={q.theme}
      prompt={q.prompt}
      left={left}
      busy={busy}
      feedback={feedback}
      run={act}
      onAnswer={async (text) => {
        const r = await answerEndless(run.runId, text);
        if (r.verdict === 'refused') {
          setFeedback(
            r.ambiguous
              ? 'Plusieurs réponses possibles : précise un peu.'
              : `Pas dans notre liste. Essaie encore (${r.attemptsLeft} essai${(r.attemptsLeft ?? 0) > 1 ? 's' : ''}).`,
          );
          setSync({ ms: r.remainingMs ?? 0, key: `${Date.now()}` });
        }
        setRun(r.run);
        return r.verdict === 'refused';
      }}
      onPass={async () => setRun(await passEndless(run.runId))}
    />
  );
}
