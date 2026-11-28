import { Label, Row } from "@/components";
import { StubMarker } from "./StubMarker";
import { RECONNECTING_TEXT } from "./texts";

/** The small notes beside a screen's title: the stub marker, and the reconnecting line. Never on the circle page. */
export function ScreenNotes({ reconnecting }: { reconnecting: boolean }) {
  return (
    <Row>
      {reconnecting ? <Label testId="reconnecting">{RECONNECTING_TEXT}</Label> : null}
      <StubMarker />
    </Row>
  );
}
