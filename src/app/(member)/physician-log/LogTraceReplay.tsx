"use client";

import type { FlaggedRep, Trace } from "@/contract";
import { BodyFigure, Button, Eyebrow, MediaSplit, ProgressBar, Quote, Row, SampleDataLabel, Stack, Text } from "@/components";
import { isStandinTrace } from "../session/standinTrace";
import { figureOf, frameWidth } from "../../reviewer/trace/replay";
import { useTracePlayer } from "../../reviewer/trace/useTracePlayer";

/** "Frame 3 of 12 · faded figure is the earlier frame" (D-234). */
export const frameLine = (index: number, count: number) => `Frame ${count === 0 ? 0 : index + 1} of ${count} · faded figure is the earlier frame`;

/**
 * One flagged rep's replay on the member's physician log (D-061, D-234): the reviewer's figure and
 * player, laid out as the design: the figure on the left, the cue, the frame and the buttons on the right.
 * Give it a `key` per rep, so another rep starts from its own first frame.
 */
export function LogTraceReplay({ trace, rep }: { trace: Trace; rep: Pick<FlaggedRep, "checkpointId" | "cue"> }) {
  const player = useTracePlayer(trace);
  const width = frameWidth(trace);
  const { ghost, parts, guide } = figureOf(trace, player.index, rep.checkpointId, width);
  const count = trace.frames.length;
  const line = frameLine(player.index, count);
  return (
    <MediaSplit
      media={<BodyFigure width={width} ghost={ghost} parts={parts} guide={guide} label="Figure of the rep" frame="plain" testId="trace-figure" />}
      side={
        <>
          {rep.cue ? (
            <Stack>
              <Eyebrow>Cue shown</Eyebrow>
              <Quote testId="trace-cue">{rep.cue}</Quote>
            </Stack>
          ) : null}
          <ProgressBar value={count <= 1 ? 1 : player.index / (count - 1)} label={line.split(" · ")[0]} testId="trace-progress" />
          <Text tone="muted" size="small" testId="trace-frame">
            {line}
          </Text>
          <Row>
            <Button onClick={player.toggle} testId="trace-play-pause">
              {player.playing ? "Pause" : "Play"}
            </Button>
            <Button variant="secondary" onClick={player.replay} testId="trace-replay">
              Replay
            </Button>
          </Row>
          {isStandinTrace(trace) ? (
            <Row>
              <SampleDataLabel />
              <Text tone="muted" size="small" testId="trace-standin">
                Drawn by the stand-in buttons, not recorded from a camera.
              </Text>
            </Row>
          ) : null}
        </>
      }
    />
  );
}
