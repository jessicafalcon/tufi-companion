import type { MemberToday } from "@/contract";
import { RowList, SampleDataLabel, Section } from "@/components";
import { capitalised, dayLabel } from "../_lib/format";

// "From your Mo history" (task 2.2, D-059), moved off Today to "Your history" (D-075). The rows as the server gave them.
const acheText = { neck: "Tight neck", shoulder: "Tight shoulders" } as const;

export function HistoryCard({ history, todayDay }: { history: MemberToday["history"]; todayDay: string }) {
  return (
    <Section label="From your Mo history" aside={<SampleDataLabel />} testId="history-card">
      <RowList items={history.map((h) => ({ key: `${h.ache}-${h.reportedOn}`, text: acheText[h.ache], end: capitalised(dayLabel(h.reportedOn, todayDay)) }))} />
    </Section>
  );
}
