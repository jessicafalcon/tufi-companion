import type { ReactNode } from "react";
import type { MemberCalendar, MemberToday } from "@/contract";
import {
  Button,
  Card,
  Disclosure,
  DisplayText,
  Headline,
  InfoTiles,
  Label,
  LinkButton,
  List,
  Notice,
  PhoneMessage,
  Row,
  RowList,
  Section,
  SlotRow,
  StatTiles,
  Text,
  TufiSays,
} from "@/components";
import { timeLabel } from "../_lib/format";
import { withQuery } from "../_lib/memberQuery";
import { BUSY_NOW_TEXT, START_NOW_TEXT, TAP_FAILED_TEXT } from "../_lib/texts";
import { busyAtRead } from "./calendar/weekBlocks";
import { achesThisWeek, firstFreeToday, nextEnergyDip } from "./lookedAt";
import { routineStatusText } from "./RoutineCard";

// Today (task 2.2, restyled in D-059 and D-075): the slot screen as a function of what the server returned. It
// decides nothing: which part shows depends only on day.state. Wording: brief, "The demo", D-201, D-059.

const acheText = { neck: "Tight neck", shoulder: "Tight shoulders" } as const;

const circleStatus = {
  none: { text: "not asked", tone: "neutral" },
  invited: { text: "asked, waiting", tone: "neutral" },
  joined: { text: "joined", tone: "good" },
  declined: { text: "declined", tone: "neutral" },
  expired: { text: "expired", tone: "neutral" },
} as const;

export type SlotActions = {
  onAccept: () => void;
  onSkip: () => void;
  onInvite: () => void;
  /** Opens "Where this came from" for the slot, or closes it when it is open. */
  onWhereSlot: () => void;
  onStart: () => void;
  onOpenSession: () => void;
  onOpenScorecard: () => void;
};

const minutesOf = (slot: { start: string; end: string }) => Math.round((Date.parse(slot.end) - Date.parse(slot.start)) / 60_000);

export function SlotView({
  today,
  todayDay,
  now,
  busy,
  tapFailed,
  actions,
  where = null,
  calendar = null,
  query = "",
}: {
  today: MemberToday;
  todayDay: string;
  /** The screen's clock: the instant `today` was read. */
  now: string;
  busy: boolean;
  tapFailed: boolean;
  actions: SlotActions;
  /** The open "where this came from" card for the slot sentence. */
  where?: ReactNode;
  /** The last read of GET /member/calendar, or null while there is none or the read failed (D-220). */
  calendar?: MemberCalendar | null;
  /** The page's query, carried on to the member pages it links to (D-203): "?scorer=standin". */
  query?: string;
}) {
  const { day, routine, circle } = today;
  const slot = day.proposedSlot;
  const slotTimes = slot ? `${timeLabel(slot.start)} to ${timeLabel(slot.end)}` : null;
  // A slot proposed as "now" stays proposed after its times have passed (D-123): its clock times
  // are written only while its start is still to come. Tufi's sentence already says "you are free now".
  const slotStartsLater = slot !== null && Date.parse(slot.start) > Date.parse(now);
  const accepted = day.state !== "no_slot" && day.state !== "slot_proposed" && day.state !== "slot_skipped";
  const proposed = slot !== null && day.state === "slot_proposed";
  // The circle hidden (D-053, D-224): an empty list, and then nothing on this screen is about the circle.
  const circleShown = circle.length > 0;
  const beforeSession = day.state === "circle_suggested" || day.state === "circle_invited";
  const withHim = circle.filter((c) => c.status === "joined");
  const busyNow = slotStartsLater && busyAtRead(calendar);
  const busyLine = busyNow ? <Text testId="busy-now">{BUSY_NOW_TEXT}</Text> : null;

  // The card's buttons (D-228, D-231): only while the slot is proposed.
  const slotActions = !proposed ? null : circleShown ? (
    <>
      <Row>
        <Button onClick={actions.onAccept} disabled={busy} testId="accept-slot">
          Accept this slot
        </Button>
        <Button variant="secondary" onClick={actions.onSkip} disabled={busy} testId="skip-slot">
          Skip this slot
        </Button>
      </Row>
      {/* A slot that is not now (D-055, D-228): the member can start anyway, without accepting it. */}
      {slotStartsLater ? (
        <>
          {busyLine}
          <Row>
            <Button variant="secondary" onClick={actions.onStart} disabled={busy} testId="start-now">
              {START_NOW_TEXT}
            </Button>
          </Row>
        </>
      ) : null}
    </>
  ) : (
    // The circle hidden (D-056, D-057, D-231): nothing to accept and nothing to skip. Tufi says the slot; the member starts, now or later.
    <>
      {busyLine}
      <Row>
        <LinkButton href={withQuery("/calendar", query)} testId="pick-another-time">
          Pick another time
        </LinkButton>
        <Button onClick={actions.onStart} disabled={busy} testId="start-now">
          {START_NOW_TEXT}
        </Button>
      </Row>
    </>
  );

  // What Tufi looked at (D-059, D-232). The calendar's two tiles only when the week was read.
  const dip = calendar ? nextEnergyDip(calendar, now) : null;
  const tiles = [
    { key: "aches", value: achesThisWeek(today.history, todayDay), caption: "aches this week", source: "Mo history · sample data", testId: "looked-aches" },
    ...(calendar
      ? [
          {
            key: "free",
            value: firstFreeToday(calendar) ?? "none today",
            caption: "first free slot",
            source: calendar.answeredBy === "google" ? "Google Calendar" : "Calendar · sample data",
            testId: "looked-free",
          },
        ]
      : []),
    ...(dip?.next ? [{ key: "energy", value: dip.next, caption: "energy dips", source: "Thryve watch · sample data", testId: "looked-energy" }] : []),
  ];

  // The slot's right side (D-075): the session's state or what to do now.
  const side =
    day.state === "session_active" ? (
      <>
        <Text strong testId="session-in-progress">
          Session in progress
        </Text>
        <Button onClick={actions.onOpenSession} testId="open-session">
          Continue session
        </Button>
      </>
    ) : (
      slotActions
    );

  // The three tiles (D-075), from what the server returned: the aches, the slot's place in the day, the slot's reason.
  const aches = [...new Set(today.history.map((h) => h.ache))].map((a, i) => (i === 0 ? acheText[a] : acheText[a].toLowerCase()));
  // D-066: the member never sees a missed slot, so a skipped one reads "Passed" too.
  const slotDay = day.state === "scored" || day.state === "berries_awarded" || day.state === "no_slot" || day.state === "slot_skipped" ? "Passed" : "To do";
  const infoTiles = [
    { key: "knowledge", label: "Mo's knowledge", value: aches.length > 0 ? aches.join(", ") : "None", testId: "tile-knowledge" },
    { key: "slot", label: "Today's time slot", value: slotDay, testId: "tile-slot" },
    { key: "energy", label: "Your energy", value: slot?.reason === "free_and_energy" ? "High" : "Low", testId: "tile-energy" },
  ];

  return (
    <>
      {/* Today's nudge (D-054, D-227): the server's text, as it arrived on the member's phone. */}
      {today.nudge ? (
        <PhoneMessage time={timeLabel(today.nudge.at)} testId="nudge">
          {today.nudge.text}
        </PhoneMessage>
      ) : null}
      {tapFailed ? <Notice testId="tap-failed">{TAP_FAILED_TEXT}</Notice> : null}

      {day.slotSentence ? (
        <Headline size="compact" testId="slot-sentence">
          {day.slotSentence.text}
        </Headline>
      ) : null}

      <SlotRow
        label={slot ? `Recommended slot · ${minutesOf(slot)} minutes` : "Recommended slot"}
        testId="slot-card"
        side={side}
        footer={
          day.slotSentence ? (
            <Disclosure summary="Where this came from" open={where !== null} onToggle={actions.onWhereSlot} testId="where-slot">
              {where}
            </Disclosure>
          ) : null
        }
      >
        {proposed ? slotStartsLater ? <DisplayText testId="proposed-slot">{`${timeLabel(slot.start)} – ${timeLabel(slot.end)}`}</DisplayText> : <DisplayText testId="slot-now">Now</DisplayText> : null}
        {/* Same rule for the accepted line (D-217): no clock times once the slot's start has come. */}
        {slotTimes && accepted ? (
          <Text size="large" testId="accepted-slot">
            {slotStartsLater ? `Slot accepted: ${slotTimes}` : "Slot accepted."}
          </Text>
        ) : null}
        {/* D-066: the member never sees a missed slot, so the day's skipped slots are not listed here. */}
      </SlotRow>

      <InfoTiles tiles={infoTiles} testId="today-tiles" />
      <Row>
        <LinkButton href={withQuery("/session", query)} variant="primary" testId="go-to-session">
          Go to session
        </LinkButton>
      </Row>

      {accepted && circleShown ? (
        <Card title="Your circle" testId="circle-card">
          {day.state === "circle_suggested" ? <TufiSays testId="circle-suggestion">Shall I ask your circle to join you for ten minutes?</TufiSays> : null}
          <List
            testId="circle-list"
            items={circle.map((c) => ({
              key: c.firstName,
              text: c.firstName,
              label: (
                <Label tone={circleStatus[c.status].tone} testId={`circle-status-${c.firstName}`}>
                  {circleStatus[c.status].text}
                </Label>
              ),
            }))}
          />
          {withHim.map((c) => (
            <Text key={c.firstName} tone="good" strong testId="with-you">
              {c.firstName} is with you.
            </Text>
          ))}
          {day.state === "circle_suggested" ? (
            <Row>
              <Button onClick={actions.onInvite} disabled={busy} testId="invite-yes">
                Yes, ask them
              </Button>
              <Button variant="secondary" onClick={actions.onStart} disabled={busy} testId="start-without">
                Start without them
              </Button>
            </Row>
          ) : null}
          {day.state === "circle_invited" ? (
            <Row>
              <Button onClick={actions.onStart} disabled={busy} testId="start-session">
                Start the session
              </Button>
            </Row>
          ) : null}
        </Card>
      ) : null}

      {!circleShown && beforeSession ? (
        // Without the circle the accepted slot leads straight to the session (contract, section 10).
        <Card testId="start-card">
          <Row>
            <Button onClick={actions.onStart} disabled={busy} testId="start-session">
              Start the session
            </Button>
          </Row>
        </Card>
      ) : null}

      {!beforeSession && (day.state === "scored" || day.state === "berries_awarded") ? (
        <Card testId="session-done-card">
          <Text>Today&apos;s session is done.</Text>
          <Row>
            <Button onClick={actions.onOpenScorecard} testId="open-scorecard">
              See the scorecard
            </Button>
          </Row>
        </Card>
      ) : null}

      <Section label="What Tufi looked at" layout="block" testId="looked-at">
        <StatTiles tiles={tiles} />
      </Section>

      <Section
        label="Up next in your routine"
        aside={
          <LinkButton href={withQuery("/routine", query)} variant="link" testId="edit-routine">
            Edit routine
          </LinkButton>
        }
        testId="routine-next"
      >
        <Row>
          <Label tone={routine.status === "validated" ? "mint" : routine.status === "changed" ? "warn" : "neutral"} size="normal" testId="routine-status">
            {routineStatusText(routine)}
          </Label>
        </Row>
        <Disclosure summary="See routine" testId="see-routine">
          <RowList
            testId="routine-next-exercises"
            items={routine.exercises.map((e, i) => ({ key: e.exerciseId, number: i + 1, text: e.name, end: `${e.sets} × ${e.reps} reps` }))}
          />
        </Disclosure>
      </Section>
    </>
  );
}
