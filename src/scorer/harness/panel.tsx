// A miniature of the session screen (src/app/(member)/session/), to try the scorer's module and
// Panel with React in a real browser before the main session adds them to scorers.tsx.
// It does what SessionScreen and SessionRunner do with a ScorerModule: one module for the life of
// the page, the Panel rendered once, start() on mount, stop() when a set reaches its target and
// on unmount. StrictMode is on, so the effects run twice as they do in the app in development.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ScorerStatus } from '@/contract';
import { EXERCISES } from '../exercises';
import { createCameraScorerModule } from '../index';

function MiniSession() {
  const [mounted] = useState(() => createCameraScorerModule());
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<ScorerStatus | null>(null);
  const [cue, setCue] = useState<string | null>(null);
  const [reps, setReps] = useState(0);
  const [sets, setSets] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const exercise = EXERCISES[index];

  useEffect(() => {
    if (!exercise) return;
    let count = 0;
    mounted.scorer
      .start(exercise, {
        status: setStatus,
        cue: (next) => setCue(next?.text ?? null),
        rep: () => {
          count += 1;
          setReps(count);
          if (count >= exercise.target.reps) {
            mounted.scorer.stop();
            setSets((done) => [...done, `${exercise.name}: ${count} reps at ${mounted.frameRate()?.toFixed(0) ?? '?'} frames/s`]);
            setReps(0);
            setCue(null);
            setIndex((i) => i + 1);
          }
        },
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => mounted.scorer.stop();
  }, [mounted, exercise]);

  const Panel = mounted.Panel;
  return (
    <div className="columns">
      <div>
        <Panel />
      </div>
      <div className="panel">
        <h2 id="exercise">{exercise ? exercise.name : 'All sets done'}</h2>
        <p>
          Status: <span id="status">{status ?? '–'}</span>
        </p>
        <p>
          Reps: <span id="count">{reps}</span>
          {exercise ? ` of ${exercise.target.reps}` : ''}
        </p>
        <p className="cue" id="cue">
          {cue ?? ''}
        </p>
        <p className="warn" id="error">
          {error ?? ''}
        </p>
        <ul id="sets">
          {sets.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <MiniSession />
  </StrictMode>,
);
