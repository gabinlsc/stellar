'use client';

import type { EndlessView } from '@stellar/shared';
import { ENDLESS_LIVES, MAX_ANSWER_LENGTH, MIN_ATTEMPT_GAP_MS, QUESTION_MS } from '@stellar/shared';
import { Check, Heart, Infinity as InfinityIcon, SkipForward, Square, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
import { themeLabel } from '@/lib/themes';
import { toastError } from '@/lib/toast';
import { useStellar } from './StellarProvider';
import { TierBadge } from './TierBadge';

function useLeft(ms: number | null, key: string): number {
  const [left, setLeft] = useState(ms ?? 0);
  useEffect(() => {
    if (ms === null) return;
    const start = performance.now();
    setLeft(ms);
    const t = setInterval(() => setLeft(Math.max(0, ms - (performance.now() - start))), 100);
    return () => clearInterval(t);
  }, [ms, key]);
  return left;
}

/** Mode sans fin : questions des archives, trois vies, hors classement. */
export function EndlessScreen() {
  const { me, setMe } = useStellar();
  const [run, setRun] = useState<EndlessView | null>(null);
  const [busy, setBusy] = useState(false);

  const act = (fn: () => Promise<EndlessView>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .then(setRun)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.code === 'too_fast') return;
        toastError(err);
      })
      .finally(() => setBusy(false));
  };

  if (!me) return <div className="card h-64 animate-pulse" aria-busy="true" />;

  if (!run) {
    return (
      <section className="card flex flex-col gap-4 p-5" aria-labelledby="endless">
        <h2 id="endless" className="text-2xl">
          Jusqu’où iras-tu ?
        </h2>
        <p>
          Des questions des parties passées, tirées au hasard, sans fin. Chaque question sans bonne
          réponse coûte une vie : tu en as {ENDLESS_LIVES}. Plus ta réponse est rare, plus tu
          marques de points (rareté estimée par la banque). Hors classement : sans effet sur ta
          journée ni tes crédits.
        </p>
        <button
          className="btn btn-banana self-start"
          disabled={busy}
          onClick={() =>
            act(async () => {
              if (!me.user) setMe(await enterOnDevice());
              return startEndless();
            })
          }
        >
          <InfinityIcon className="h-5 w-5" strokeWidth={3} aria-hidden /> Commencer
        </button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="endless-q">
      <div className="card flex flex-wrap items-center gap-4 p-4" role="group" aria-label="Partie">
        <p
          className="flex items-center gap-1"
          role="img"
          aria-label={`${run.lives} vie${run.lives > 1 ? 's' : ''}`}
        >
          {Array.from({ length: ENDLESS_LIVES }, (_, i) => (
            <Heart
              key={i}
              className={`h-6 w-6 ${i < run.lives ? 'fill-coral' : 'opacity-30'}`}
              strokeWidth={3}
              aria-hidden
            />
          ))}
        </p>
        <p className="font-bold">
          {run.found} bonne{run.found > 1 ? 's' : ''} réponse{run.found > 1 ? 's' : ''}
        </p>
        <p className="font-bold">{run.score} points</p>
        <p className="text-sm">Record : {run.best} points</p>
      </div>
      {run.current ? (
        <Question run={run} setRun={setRun} busy={busy} act={act} />
      ) : (
        <div className="card flex flex-col gap-3 p-5">
          {run.last && (
            <>
              <h2 id="endless-q" className="text-2xl">
                {run.last.label ? `${run.last.label} !` : 'Pas de réponse'}
              </h2>
              <p>{run.last.prompt}</p>
              {run.last.label && (
                <p className="flex items-center gap-2">
                  {run.last.tier && <TierBadge tier={run.last.tier} />} +{run.last.points} points
                </p>
              )}
              {run.last.lifeLost && <p className="font-bold">Une vie en moins.</p>}
              <p className="text-sm">{run.last.anecdote}</p>
              <a
                className="text-xs underline"
                href={run.last.source.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Source : {run.last.source.title}
              </a>
            </>
          )}
          {run.over ? (
            <>
              <p className="font-display text-2xl font-bold">
                Partie terminée : {run.score} points
                {run.score > 0 && run.score >= run.best ? ', nouveau record !' : ''}
              </p>
              <button
                className="btn btn-banana self-start"
                disabled={busy}
                onClick={() => act(startEndless)}
              >
                <InfinityIcon className="h-5 w-5" strokeWidth={3} aria-hidden /> Rejouer
              </button>
            </>
          ) : (
            <div className="flex flex-wrap gap-3">
              <button
                className="btn btn-banana"
                autoFocus
                disabled={busy}
                onClick={() => act(() => nextEndless(run.runId))}
              >
                Question suivante
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => act(() => stopEndless(run.runId))}
              >
                <Square className="h-5 w-5" strokeWidth={3} aria-hidden /> Arrêter là
              </button>
            </div>
          )}
        </div>
      )}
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
  act: (fn: () => Promise<EndlessView>) => void;
}) {
  const q = run.current!;
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sync, setSync] = useState({ ms: q.remainingMs, key: `${run.runId}:${q.position}` });
  const input = useRef<HTMLInputElement>(null);
  const lastSent = useRef(0);
  useEffect(() => {
    setSync({ ms: q.remainingMs, key: `${run.runId}:${q.position}` });
    setText('');
    setFeedback(null);
    input.current?.focus();
    // Nouvelle question seulement.
  }, [run.runId, q.position]);
  const left = useLeft(sync.ms, sync.key);
  useEffect(() => {
    if (left > 0) return;
    const t = setTimeout(() => {
      fetchEndless(run.runId).then(setRun).catch(toastError);
    }, 800);
    return () => clearTimeout(t);
  }, [left, run.runId, setRun]);
  const seconds = Math.ceil(left / 1000);

  return (
    <div className="card flex flex-col gap-4 p-5">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
        <span>Question {q.position}</span>
        <span className="rounded-full border-3 border-ink bg-lilac px-3 py-0.5">
          {themeLabel(q.theme)}
        </span>
      </p>
      <h2 id="endless-q" className="text-2xl sm:text-3xl">
        {q.prompt}
      </h2>
      <div className="flex items-center gap-3">
        <Timer className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
        <div
          className="h-4 flex-1 overflow-hidden rounded-full border-3 border-ink bg-white"
          role="progressbar"
          aria-label="Temps restant"
          aria-valuemin={0}
          aria-valuemax={20}
          aria-valuenow={seconds}
          aria-valuetext={`${seconds} secondes`}
        >
          <div
            className={`h-full ${seconds <= 3 ? 'bg-coral' : 'bg-mint'}`}
            style={{ width: `${Math.round((left / QUESTION_MS) * 100)}%` }}
          />
        </div>
        <span className="w-10 text-right font-display text-xl font-bold tabular-nums" aria-hidden>
          {seconds}
        </span>
      </div>
      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          act(async () => {
            const wait = lastSent.current + MIN_ATTEMPT_GAP_MS + 50 - Date.now();
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            lastSent.current = Date.now();
            const r = await answerEndless(run.runId, text);
            if (r.verdict === 'refused') {
              setFeedback(
                r.ambiguous
                  ? 'Plusieurs réponses possibles : précise un peu.'
                  : `Pas dans notre liste. Essaie encore (${r.attemptsLeft} essai${(r.attemptsLeft ?? 0) > 1 ? 's' : ''}).`,
              );
              setSync({ ms: r.remainingMs ?? 0, key: `${Date.now()}` });
              setText('');
              input.current?.focus();
            }
            return r.run;
          });
        }}
      >
        <label htmlFor="endless-answer" className="sr-only">
          Ta réponse
        </label>
        <input
          id="endless-answer"
          ref={input}
          className="min-h-11 flex-1 rounded-xl border-3 border-ink bg-white px-3 text-lg"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_ANSWER_LENGTH}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          placeholder="Ta réponse…"
        />
        <button className="btn btn-banana" type="submit" disabled={busy || left <= 0}>
          <Check className="h-5 w-5" strokeWidth={3} aria-hidden /> Valider
        </button>
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() => act(() => passEndless(run.runId))}
        >
          <SkipForward className="h-5 w-5" strokeWidth={3} aria-hidden /> Passer
        </button>
      </form>
      <p aria-live="polite" className="min-h-6 font-bold text-red-800">
        {feedback}
      </p>
    </div>
  );
}
