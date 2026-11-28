"use client";

import type { FlaggedRep, Trace } from "@/contract";
import { BodyFigure, Button, Row, Stack, Text } from "@/components";
import { figureOf, frameWidth } from "./replay";
import { useTracePlayer } from "./useTracePlayer";

/** What the figure is about: the rep's checkpoint, and its cue when the route gave one. */
export type FlaggedFor = Pick<FlaggedRep, "checkpointId" | "cue">;

/**
 * One frame of a trace as a body, with the first frame faint behind it, the guidance for the rep's
 * checkpoint, a caption with its cue, and its place in the trace (D-219). No image: shapes from numbers.
 */
export function TraceFrame({ trace, index, flagged }: { trace: Trace; index: number; flagged?: FlaggedFor }) {
  const width = frameWidth(trace);
  const { ghost, parts, guide } = figureOf(trace, index, flagged?.checkpointId, width);
  return (
    <Stack>
      <BodyFigure width={width} ghost={ghost} parts={parts} guide={guide} label="Figure of the rep" testId="trace-figure" />
      {flagged?.cue ? (
        <Text size="small" testId="trace-caption">
          {flagged.checkpointId}: {flagged.cue}
        </Text>
      ) : null}
      <Text tone="muted" size="small" testId="trace-frame">
        Frame {trace.frames.length === 0 ? 0 : index + 1} of{" "}
        {trace.frames.length}
      </Text>
    </Stack>
  );
}

/**
 * Plays a trace at its own timing, starting at once, and stops on the last frame.
 * Give it a `key` per rep, so that another rep starts from its own first frame.
 */
export function TraceReplay({ trace, flagged }: { trace: Trace; flagged?: FlaggedFor }) {
  const player = useTracePlayer(trace);

  return (
    <Stack>
      <TraceFrame trace={trace} index={player.index} flagged={flagged} />
      <Row>
        <Button
          variant="secondary"
          onClick={player.toggle}
          testId="trace-play-pause"
        >
          {player.playing ? "Pause" : "Play"}
        </Button>
        <Button
          variant="secondary"
          onClick={player.replay}
          testId="trace-replay"
        >
          Replay
        </Button>
      </Row>
    </Stack>
  );
}
