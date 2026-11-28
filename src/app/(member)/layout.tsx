import { Suspense, type ReactNode } from "react";
import { AppShell, SideBySide } from "@/components";
import { MemberOpenSetting } from "./MemberOpenSetting";
import { MemberSidebar, MemberSidebarWithQuery } from "./MemberSidebar";
import { MemberTodayProvider } from "./MemberTodayProvider";
import { MirroredPhone } from "./MirroredPhone";
import { OpenMember } from "./OpenMember";
import { openMemberDecision, readMemberAccess } from "./memberAccess";
import { ScorecardProvider } from "./scorecard/ScorecardProvider";

// The member's screens, in the shell of D-059: the sidebar, the page, and the mirrored phone beside it
// when the circle is shown. The day is polled once (MemberTodayProvider); the scorecard is read once for
// the shell (ScorecardProvider). With MEMBER_OPEN on and no valid member cookie, no page is drawn: the
// visitor is signed in as the member first and comes back to the page asked for (D-062, D-239).
export default async function MemberLayout({ children }: { children: ReactNode }) {
  const access = await readMemberAccess();
  if (openMemberDecision(access) === "open") return <OpenMember />;
  return (
    <MemberOpenSetting open={access.open}>
      <MemberTodayProvider>
        <ScorecardProvider>
          <AppShell
            sidebar={
              <Suspense fallback={<MemberSidebar query="" />}>
                <MemberSidebarWithQuery />
              </Suspense>
            }
          >
            <SideBySide aside={<MirroredPhone />}>{children}</SideBySide>
          </AppShell>
        </ScorecardProvider>
      </MemberTodayProvider>
    </MemberOpenSetting>
  );
}
