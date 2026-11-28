import { pickScorerKind } from "./scorers";
import { SessionScreen } from "./SessionScreen";

// The session screen (task 2.4). ?scorer=standin or ?scorer=camera chooses the scorer for this visit;
// without it, SCORER_DEFAULT decides (D-203). ?voice=off or ?voice=on switches the voice that says the cue (D-212).
// ?via=tufi, carried from the nudge's link, marks a session the member did not open themselves (D-249).
export default async function Page(props: PageProps<"/session">) {
  const query = await props.searchParams;
  return <SessionScreen requested={pickScorerKind(query.scorer, process.env.SCORER_DEFAULT)} voice={query.voice} via={query.via === "tufi" ? "tufi" : undefined} />;
}
