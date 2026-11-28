import type { Provenance } from "@/contract";
import { Button, Card, Code, Label, List, Notice, Row, Stack, Text } from "@/components";
import { timeLabel } from "../../_lib/format";
import { TAP_FAILED_TEXT } from "../../_lib/texts";

// "Where this came from" (task 2.8): the events, the rule and its version, and for a sentence the
// model call behind it. Everything is shown as the server sent it (D-207).

export type ProvenanceSubjectName = "berries" | "totals" | "slot" | "comparison";

const titles: Record<ProvenanceSubjectName, string> = {
  berries: "Where the berries came from",
  totals: "Where today's counts came from",
  slot: "Where Tufi's sentence about the slot came from",
  comparison: "Where Tufi's comparison came from",
};

const actors = { member: "member", circle: "circle member", reviewer: "reviewer", system: "Tufi's rules", seed: "seed" } as const;

export function ProvenanceView({
  subject,
  provenance,
  failed,
  onClose,
}: {
  subject: ProvenanceSubjectName;
  /** Null while it is being read. */
  provenance: Provenance | null;
  failed: boolean;
  onClose: () => void;
}) {
  return (
    <Card
      title={titles[subject]}
      label={
        <Button variant="secondary" onClick={onClose} testId="provenance-close">
          Close
        </Button>
      }
      testId="provenance"
    >
      {failed ? <Notice testId="provenance-failed">{TAP_FAILED_TEXT}</Notice> : null}
      {!provenance && !failed ? <Text tone="muted">Loading</Text> : null}
      {provenance ? (
        <Stack>
          <Row>
            <Text strong>Rule</Text>
            {provenance.rule ? (
              <>
                <Text testId="provenance-rule">{provenance.rule.name}</Text>
                <Label testId="provenance-rule-version">version {provenance.rule.versionId}</Label>
              </>
            ) : (
              <Text tone="muted" testId="provenance-rule">
                No rule
              </Text>
            )}
          </Row>

          {provenance.modelCall ? (
            <Stack>
              <Row>
                <Text strong>Sentence</Text>
                <Text testId="provenance-writer">
                  {provenance.modelCall.usedTemplate
                    ? "Written by the template"
                    : `Written by the model ${provenance.modelCall.model} (${provenance.modelCall.provider})`}
                </Text>
                <Label tone={provenance.modelCall.checkPassed ? "good" : "warn"} testId="provenance-check">
                  {provenance.modelCall.checkPassed ? "check passed" : "check not passed"}
                </Label>
              </Row>
              {provenance.modelCall.checkReason ? <Text tone="muted" testId="provenance-check-reason">{provenance.modelCall.checkReason}</Text> : null}
              <Text tone="muted" size="small">
                Facts given for the sentence
              </Text>
              <Code testId="provenance-facts">{JSON.stringify(provenance.modelCall.facts, null, 2)}</Code>
              {provenance.modelCall.output ? (
                <>
                  <Text tone="muted" size="small">
                    Output
                  </Text>
                  <Code testId="provenance-output">{provenance.modelCall.output}</Code>
                </>
              ) : null}
            </Stack>
          ) : null}

          <Text strong>Events</Text>
          {provenance.events.length === 0 ? (
            <Text tone="muted" testId="provenance-no-events">
              No events yet.
            </Text>
          ) : (
            <List
              testId="provenance-events"
              items={provenance.events.map((e) => ({
                key: String(e.seq),
                text: (
                  <Stack>
                    <Text strong testId="provenance-event-type">
                      {e.type}
                    </Text>
                    <Code>{JSON.stringify(e.payload)}</Code>
                  </Stack>
                ),
                label: (
                  <Text tone="muted" size="small">
                    event {e.seq}, {timeLabel(e.occurredAt)}, written by {actors[e.actor]}
                  </Text>
                ),
              }))}
            />
          )}
        </Stack>
      ) : null}
    </Card>
  );
}
