import { BrandVideo, Button, Card, LinkButton, Notice, Row, Stack, Text, TextField } from "@/components";
import { TAP_FAILED_TEXT } from "../_lib/texts";
import type { DemoAccounts } from "@/contract";

// The /demo page (D-209, D-049, D-213; D-074, D-075, D-076): the video whole, the member, and the reset.
// With MEMBER_OPEN on the server asks for no key; otherwise the key is asked once, as before.

export type ResetResult = "done" | "refused" | "failed" | null;
/** What happened to the key, or to a sign-in made with it. */
export type KeyResult = "refused" | "failed" | null;

const resultText = { done: "The demo is back at its start.", refused: "The key was not accepted.", failed: TAP_FAILED_TEXT } as const;

/** Before the server has accepted a key (MEMBER_OPEN off): one field, for the links, the sign-in and the reset. */
export function DemoKeyView({ typed, busy, result, onKey, onSubmit }: { typed: string; busy: boolean; result: KeyResult; onKey: (key: string) => void; onSubmit: () => void }) {
  return (
    <Card title="Demo key" testId="demo-key-card">
      <TextField label="Demo key" value={typed} onChange={onKey} onEnter={onSubmit} secret testId="demo-key" />
      <Row>
        <Button onClick={onSubmit} disabled={busy || typed === ""} testId="demo-key-button">
          Show the links
        </Button>
      </Row>
      {result ? <Notice testId="demo-key-result">{resultText[result]}</Notice> : null}
    </Card>
  );
}

export function DemoView({
  accounts,
  busy,
  signIn,
  reset,
  memberHref = null,
  onOpenMember,
  onReset,
}: {
  accounts: DemoAccounts;
  busy: boolean;
  /** Set when a sign-in did not get through. A refused one sends the page back to the key field. */
  signIn: KeyResult;
  reset: ResetResult;
  /** With no key (MEMBER_OPEN on, D-074): the open-member route, followed as a plain link. Otherwise the sign-in with the key. */
  memberHref?: string | null;
  onOpenMember: () => void;
  onReset: () => void;
}) {
  return (
    <Stack>
      <BrandVideo src="/brand/tufi-animation.mp4" testId="demo-video" />
      {signIn ? <Notice testId="demo-sign-in-result">{resultText[signIn]}</Notice> : null}
      <Card title="The member" testId="demo-member">
        <Text tone="muted">The member&apos;s screens, for the laptop on stage.</Text>
        <Row>
          {memberHref ? (
            <LinkButton href={memberHref} plain variant="primary" testId="open-member">
              {`Open as ${accounts.member.firstName}`}
            </LinkButton>
          ) : (
            <Button onClick={onOpenMember} disabled={busy} testId="open-member">
              Open as {accounts.member.firstName}
            </Button>
          )}
        </Row>
      </Card>

      <Card title="Reset" testId="demo-reset">
        <Text tone="muted">Returns the demo to its seeded start. Today&apos;s session and berries are removed.</Text>
        <Row>
          <Button variant="secondary" onClick={onReset} disabled={busy} testId="demo-reset-button">
            Reset the demo
          </Button>
        </Row>
        {reset ? (
          <Notice tone={reset === "done" ? "good" : "neutral"} testId="demo-reset-result">
            {resultText[reset]}
          </Notice>
        ) : null}
      </Card>
    </Stack>
  );
}
