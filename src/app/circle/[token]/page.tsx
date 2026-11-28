import type { Metadata } from "next";
import { CirclePage } from "./CirclePage";

// What a link preview on a phone shows. The person opening this page is not a member, so the head
// says nothing about what the app is for: a neutral title, and `null` removes the description the
// root layout would otherwise hand down (decided by Jessica, 27 Nov).
export const metadata: Metadata = {
  title: "Invitation",
  description: null,
};

// The circle member's page (task 2.3). The token in the address is the only credential.
export default async function Page(props: PageProps<"/circle/[token]">) {
  const { token } = await props.params;
  return <CirclePage token={token} />;
}
