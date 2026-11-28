// GET /api/member/provenance?subject=berries|totals|slot|comparison: the "where this came from" view.
import { ProvenanceSubject } from "@/contract";
import { provenance } from "@/db/workflow/today";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { HttpError, respond } from "../../_lib/http";

export async function GET(request: Request) {
  return respond(async () => {
    const member = await requireMember();
    const subject = ProvenanceSubject.safeParse(new URL(request.url).searchParams.get("subject"));
    if (!subject.success) throw new HttpError("invalid_body", "subject must be berries, totals, slot or comparison.");
    return provenance(deps(), member.id, subject.data);
  });
}
