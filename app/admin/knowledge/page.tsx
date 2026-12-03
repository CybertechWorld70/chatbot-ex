import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import KnowledgeManager from "./knowledge-manager";
import { isKnowledgeAdmin } from "@/lib/knowledge";

export default async function KnowledgePage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  if (!isKnowledgeAdmin(userId)) {
    return (
      <main className="knowledge-access-page">
        <h1>Knowledge-base access required</h1>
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

  return <KnowledgeManager />;
}
