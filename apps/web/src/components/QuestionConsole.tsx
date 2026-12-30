'use client';

import { MAX_ANSWER_LENGTH, MIN_ATTEMPT_GAP_MS } from '@stellar/shared';
import { useEffect, useRef, useState } from 'react';
import { themeLabel } from '@/lib/themes';
import { Dial } from './Instruments';

/** La question, son chrono et le champ de réponse : le même pupitre pour la partie du jour, le mode sans fin et les duels. */
export function QuestionConsole({
  id,
  headingId,
  questionKey,
  theme,
  prompt,
  left,
  busy,
  feedback,
  run,
  onAnswer,
  onPass,
}: {
  id: string;
  headingId: string;
  /** Change à chaque nouvelle question : le champ se vide et reprend le focus. */
  questionKey: string;
  theme: string;
  prompt: string;
  left: number;
  busy: boolean;
  feedback: string | null;
  /** Exécute une action si aucune autre n'est en cours. */
  run: (fn: () => Promise<void>) => void;
  /** Envoie la réponse ; vrai si elle est refusée et qu'on peut réessayer. */
  onAnswer: (text: string) => Promise<boolean>;
  onPass: () => Promise<void>;
}) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const lastSent = useRef(0);
  useEffect(() => {
    setText('');
    input.current?.focus();
  }, [questionKey]);

  const submit = () => {
    if (!text.trim()) return;
    run(async () => {
      // Le serveur refuse deux essais à moins de MIN_ATTEMPT_GAP_MS : on attend plutôt que de perdre la réponse.
      const wait = lastSent.current + MIN_ATTEMPT_GAP_MS + 50 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastSent.current = Date.now();
      if (await onAnswer(text)) {
        setText('');
        input.current?.focus();
      }
    });
  };

  return (
    <div className="question">
      <Dial left={left} />
      <div className="question-text">
        <p className="muted">{themeLabel(theme)}</p>
        <h2 id={headingId}>{prompt}</h2>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={id} className="sr-only">
          Ta réponse
        </label>
        <input
          id={id}
          ref={input}
          className="field"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_ANSWER_LENGTH}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          placeholder="Ta réponse"
        />
        <button className="btn btn-go" type="submit" disabled={busy || left <= 0}>
          Valider
        </button>
        <button className="btn" type="button" disabled={busy} onClick={() => run(onPass)}>
          Passer
        </button>
      </form>
      <p aria-live="polite" className="feedback">
        {feedback}
      </p>
    </div>
  );
}
