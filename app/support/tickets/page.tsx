import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import SupportTicketHub from "./support-ticket-hub";

export default async function SupportTicketsPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return <SupportTicketHub />;
}
