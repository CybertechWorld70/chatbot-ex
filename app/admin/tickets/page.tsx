import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import SupportInbox from "./support-inbox";
import { isSupportAgent } from "@/lib/tickets";

export default async function SupportInboxPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  if (!isSupportAgent(userId)) {
    return (
      <main className="knowledge-access-page">
        <h1>Support inbox access required</h1>
        <p>
          Add your Clerk user ID to <code>ADMIN_CLERK_USER_IDS</code> in
          <code> .env.local</code>, then restart the app.
        </p>
        <p className="knowledge-user-id">
          Your Clerk user ID: <code>{userId}</code>
        </p>
        <Link href="/">Back to chat</Link>
      </main>
    );
  }

  return <SupportInbox />;
}
