"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { BodyFigure, Section } from "@/components";
import { REFERENCE_LABEL } from "../../_lib/texts";
import { frameToShow, referenceFigure, runLoop } from "./reference";
import { referenceMotion, type ReferenceMotion } from "./referenceSource";

const browserClock = { request: (tick: (now: number) => void) => requestAnimationFrame(tick), cancel: (id: number) => cancelAnimationFrame(id) };

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const subscribeReducedMotion = (onChange: () => void) => {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const reducedMotionNow = () => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(REDUCED_MOTION).matches;

/** True while the member's system asks for reduced motion. False on the server. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, reducedMotionNow, () => false);
}

/**
 * The exercise done cleanly, looping (D-071): the reviewer's body figure, mirrored like the camera
 * picture, with the camera panel's skeleton and the exercise's guide lines on it. Nothing when the
 * exercise has no motion. With reduced motion asked for, one still frame, the rep's top, and no loop.
 * Give it a `key` per exercise, so another exercise starts from its first frame.
 */
export function ReferenceAnimation({
  exerciseId,
  checkpointIds,
  motionFor = referenceMotion,
}: {
  exerciseId: string;
  checkpointIds: readonly string[];
  /** The scorer's motion for an exercise (D-071); a test gives its own. */
  motionFor?: (exerciseId: string) => ReferenceMotion | null;
}) {
  // Worked out once per exercise: the screen renders on every poll and rep, and the loop must not restart.
  const ids = checkpointIds.join(" ");
  const figure = useMemo(() => referenceFigure(motionFor(exerciseId), ids === "" ? [] : ids.split(" ")), [motionFor, exerciseId, ids]);
  const reduced = usePrefersReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!figure || reduced || figure.frames.length < 2) return;
    return runLoop(figure, setIndex, browserClock);
  }, [figure, reduced]);

  if (!figure) return null;
  const frame = figure.frames[frameToShow(figure, index, reduced)];
  return (
    <Section label={REFERENCE_LABEL} testId="reference">
      <BodyFigure width={figure.width} ghost={[]} parts={frame.parts} guide={null} guides={frame.guides} skeleton={frame.skeleton} mirrored view={figure.view} label={REFERENCE_LABEL} frame="column" testId="reference-figure" />
    </Section>
  );
}
