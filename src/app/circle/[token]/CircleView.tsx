import { circleTexts, type CircleView as CircleViewData } from "@/contract";
import { Button, PhoneScreen, Text } from "@/components";

// The circle member's page as a function of the circle's view. Every word on it comes from
// `circleTexts` in the contract: no count, no exercise name, no ache, and no other text (D-202).
export function CircleView({
  view,
  busy,
  onAccept,
  onDecline,
  onCheer,
}: {
  view: CircleViewData | null;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onCheer: () => void;
}) {
  if (!view) return <PhoneScreen>{null}</PhoneScreen>;
  const name = view.memberFirstName;

  if (view.invitation === "invited") {
    return (
      <PhoneScreen>
        {/* The invitation is the button: a tap accepts. */}
        <Button size="large" onClick={onAccept} disabled={busy} testId="circle-invitation">
          {circleTexts.invitation(name)}
        </Button>
        {/* Declines (D-049). Kept secondary so a thumb aiming at the invitation does not land on it:
            outlined instead of filled, the smaller size, and the phone column's gap between the two. */}
        <Button variant="secondary" size="normal" onClick={onDecline} disabled={busy} testId="circle-decline">
          {circleTexts.declineButton}
        </Button>
      </PhoneScreen>
    );
  }

  if (view.invitation === "joined") {
    if (view.showedUp) {
      return (
        <PhoneScreen>
          <Text size="large" testId="circle-showed-up">
            {circleTexts.showedUp(name)}
          </Text>
        </PhoneScreen>
      );
    }
    return (
      <PhoneScreen>
        <Text size="large" testId="circle-joined">
          {circleTexts.joined(name)}
        </Text>
        {view.session !== "finished" ? (
          <Button size="large" onClick={onCheer} disabled={busy || !view.canCheer} testId="circle-cheer">
            {circleTexts.cheerButton}
          </Button>
        ) : null}
      </PhoneScreen>
    );
  }

  return <PhoneScreen>{null}</PhoneScreen>;
}
