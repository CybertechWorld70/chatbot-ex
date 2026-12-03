import { auth } from "@clerk/nextjs/server";
import {
  createKnowledgeEntry,
  isKnowledgeAdmin,
  parseKnowledgeEntryInput,
} from "@/lib/knowledge";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

async function authorizeKnowledgeAdmin() {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Sign in to manage FAQs." }, { status: 401 });
  }
  if (!isKnowledgeAdmin(userId)) {
    return Response.json(
      { error: "You are not authorized to manage FAQs." },
      { status: 403 },
    );
  }
  return null;
}

export async function GET() {
  const authorizationError = await authorizeKnowledgeAdmin();
  if (authorizationError) return authorizationError;

  try {
    const result = await getDatabasePool().query(
      `SELECT
         id,
         question,
         answer,
         source_label AS "sourceLabel",
         enabled,
         created_at AS "createdAt",
         updated_at AS "updatedAt"
       FROM knowledge_entries
       ORDER BY updated_at DESC`,
    );
    return Response.json({ entries: result.rows });
  } catch (error) {
    console.error(
      "Could not load FAQ entries:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The FAQ knowledge base is temporarily unavailable." },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  const authorizationError = await authorizeKnowledgeAdmin();
  if (authorizationError) return authorizationError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const input = parseKnowledgeEntryInput(body);
  if (!input) {
    return Response.json(
      {
        error:
          "Provide a question (up to 300 characters), answer (up to 6,000 characters), and source label (up to 120 characters).",
      },
      { status: 400 },
    );
  }

  try {
    const entry = await createKnowledgeEntry(getDatabasePool(), input);
    return Response.json({ entry }, { status: 201 });
  } catch (error) {
    console.error(
      "Could not create FAQ entry:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The FAQ entry could not be saved." },
      { status: 503 },
    );
  }
}
