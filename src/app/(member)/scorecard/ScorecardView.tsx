import type { ReactNode } from "react";
import type { Scorecard } from "@/contract";
import {
  BarLegend,
  Button,
  Card,
  DataTable,
  DayBar,
  DayEntry,
  DayRow,
  DayRows,
  Headline,
  LedgerPanel,
  Notice,
  Row,
  SampleDataLabel,
  Section,
  StatTiles,
  Text,
} from "@/components";
import { capitalised, dayLabel } from "../../_lib/format";
import { TAP_FAILED_TEXT } from "../../_lib/texts";
import { PhysicianLogSend } from "../physician-log/PhysicianLogView";

// The scorecard as a function of what the server returned (task 2.5, restyled in D-059, D-235). The
// berries and the counts are the server's; the screen only adds up the week's tiles and draws the bars.

/** The serif line once today's berries are in (D-075). */
export const earnedLine = (n: number) => `Today you earned ${n} ${n === 1 ? "berry" : "berries"}.`;

/** The line in place of the comparison before a session today (D-235). */
export const emptyLine = (slotStart: string | null) => (slotStart ? `Today's slot is at ${slotStart}. Nothing logged yet.` : "Nothing logged yet today.");

type DayNumbers = { detected: number; metForm: number; target: number };

/** "4 of 18 reps met the form, 6 detected"; each part of the bar over max(detected, target), so a redone rep never overflows it. */
function bar({ detected, metForm, target }: DayNumbers, testId?: string) {
  const whole = Math.max(detected, target, 1);
  return <DayBar met={metForm / whole} off={Math.max(0, detected - metForm) / whole} label={`${metForm} of ${target} reps met the form, ${detected} detected`} testId={testId} />;
}

const sumOf = (rows: DayNumbers[]): DayNumbers => rows.reduce((a, r) => ({ detected: a.detected + r.detected, metForm: a.metForm + r.metForm, target: a.target + r.target }), { detected: 0, metForm: 0, target: 0 });

export function ScorecardView({
  card,
  exerciseNames,
  todayDay,
  slotStart = null,
  busy,
  tapFailed,
  onBack,
  onOpenLog,
  onSendLog,
  onWhere,
  where,
  circleShown = true,
}: {
  card: Scorecard;
  /** Names of the routine's exercises by id, from MemberToday. */
  exerciseNames: Record<string, string>;
  todayDay: string;
  /** The proposed slot's start ("16:05") while it is later than the screen's clock, else null. */
  slotStart?: string | null;
  busy: boolean;
  tapFailed: boolean;
  onBack: () => void;
  onOpenLog: () => void;
  onSendLog: () => void;
  /** Opens "where this came from" for one thing on the card. */
  onWhere: (subject: "berries" | "totals" | "comparison") => void;
  /** The open "where this came from" card, shown under what it explains. */
  where: { subject: string; card: ReactNode } | null;
  /** False when the circle is hidden (D-053, D-224): the card then has no line about the circle. The numbers are the server's either way. */
  circleShown?: boolean;
}) {
  const whereLink = (subject: "totals" | "comparison") => (
    <Row>
      <Button variant="link" size="small" onClick={() => onWhere(subject)} testId={`where-${subject}`}>
        Where this came from
      </Button>
    </Row>
  );
  const whereFor = (subject: string) => (where && where.subject === subject ? where.card : null);

  const { today } = card;
  const berries = today?.berries;
  const todaySum = today ? sumOf(today.totals) : null;
  const anySample = card.earlierDays.some((d) => d.isSample);
  const daysWithSession = card.earlierDays.filter((d) => d.detected > 0).length + (today ? 1 : 0);
  const week = sumOf([...card.earlierDays, ...(todaySum ? [todaySum] : [])]);

  return (
    <>
      {/* The serif line (D-075): today's berries as the server gave them; before a session, a fixed line from the data. */}
      {berries ? (
        <Headline size="large" testId="today-earned">
          {earnedLine(berries.total)}
        </Headline>
      ) : !today ? (
        <Headline size="large" testId="scorecard-empty-line">
          {emptyLine(slotStart)}
        </Headline>
      ) : null}

      <Section label="This week" aside={anySample ? <SampleDataLabel testId="week-sample" /> : null} layout="block" testId="week-tiles">
        <StatTiles
          tiles={[
            { key: "balance", value: card.berryBalance, caption: "berry balance", testId: "berry-balance" },
            { key: "days", value: `${daysWithSession} of ${card.earlierDays.length + 1}`, caption: "days with a session", testId: "week-days" },
            { key: "reps", value: `${week.metForm} of ${week.target}`, caption: "reps met the form", testId: "week-reps" },
          ]}
        />
      </Section>

      <DayEntry heading="Today" tag={null} testId="today-card">
        {today ? (
          <>
            <DataTable
              scroll
              testId="today-totals"
              columns={["Exercise", "Detected", "Met the form", "Target"]}
              rows={today.totals.map((t) => ({ key: t.exerciseId, cells: [exerciseNames[t.exerciseId] ?? t.exerciseId, t.detected, t.metForm, t.target] }))}
            />
            {whereLink("totals")}
          </>
        ) : (
          <Text tone="muted" testId="no-session">
            No session yet today.
          </Text>
        )}
      </DayEntry>
      {whereFor("totals")}

      <Section
        label="Day by day"
        aside={
          <BarLegend
            items={[
              { key: "met", text: "Met the form", tone: "met" },
              { key: "off", text: "Detected, outside the form", tone: "off" },
            ]}
          />
        }
        testId="day-by-day"
      >
        <DayRows testId="earlier-days">
          {card.earlierDays.map((d) => (
            <DayRow
              key={d.day}
              testId={`earlier-days-row-${d.day}`}
              label={capitalised(dayLabel(d.day, todayDay))}
              tag={d.isSample ? (d.detected > 0 ? "sample data" : "sample data · no session") : d.detected > 0 ? undefined : "no session"}
              sampleTag={d.isSample}
              bar={bar(d)}
              count={d.detected > 0 ? `${d.metForm} of ${d.target}` : "—"}
              berries={`${d.berries} berries`}
            />
          ))}
        </DayRows>
        <DayRow
          testId="day-row-today"
          label="Today"
          tag={slotStart && !today ? `slot at ${slotStart}` : undefined}
          bar={todaySum ? bar(todaySum) : <DayBar met={0} off={0} label="No session yet today" />}
          count={todaySum ? `${todaySum.metForm} of ${todaySum.target}` : "—"}
          berries={berries ? `${berries.total} berries` : undefined}
        />
      </Section>

      {berries && today ? (
        <>
          <LedgerPanel
            label="Today's berries"
            testId="berries-card"
            rowsTestId="berries-breakdown"
            rows={[
              ...(berries.rewarded
                ? [
                    { key: "showedUp", text: "Showed up", value: berries.showedUp },
                    { key: "form", text: "Reps that met the form", value: berries.form },
                    { key: "finished", text: "Finished every set", value: berries.finished },
                  ]
                : [{ key: "not-rewarded", text: <Text tone="muted">Not rewarded: one rewarded session a day.</Text>, value: "" }]),
              ...(today.circleJoined && circleShown && berries.boost - (berries.openedByMemberBonus ?? 0) > 0
                ? [
                    {
                      key: "boost",
                      text: "Someone from your circle joined",
                      value: (
                        <Text tone="good" strong testId="berries-boost">
                          +{berries.boost - (berries.openedByMemberBonus ?? 0)}
                        </Text>
                      ),
                    },
                  ]
                : []),
              // Opening the app yourself, not through Tufi's link (D-249). The multiplier is read back from the
              // stored breakdown, since it is a value of the berry rules and not of this screen.
              ...(berries.openedByMemberBonus
                ? [{ key: "opened-by-member", text: `You opened the app yourself · ${Math.round(berries.total / (berries.total - berries.openedByMemberBonus))}×`, value: `+${berries.openedByMemberBonus}` }]
                : []),
              {
                key: "total",
                text: "Session",
                value: (
                  <Button variant="link" size="inline" onClick={() => onWhere("berries")} testId="berries-total">
                    {berries.total}
                  </Button>
                ),
              },
            ]}
            footer="A missed day earns zero. Berries already earned are never taken away."
          />
          {whereFor("berries")}
        </>
      ) : null}

      {card.physicianLogReady ? (
        <Card testId="physician-log-card">
          {tapFailed ? <Notice testId="tap-failed">{TAP_FAILED_TEXT}</Notice> : null}
          <Text strong testId="physician-log-state">
            Log for a physician: {card.physicianLogSentAt ? "sent" : "ready"}
          </Text>
          <Row>
            <Button variant="secondary" onClick={onOpenLog} testId="physician-log-open">
              Open the log
            </Button>
          </Row>
          <PhysicianLogSend ready sentAt={card.physicianLogSentAt} busy={busy} onSend={onSendLog} />
        </Card>
      ) : null}

      <Row>
        <Button onClick={onBack} testId="scorecard-back">
          Back to today
        </Button>
      </Row>
    </>
  );
}
