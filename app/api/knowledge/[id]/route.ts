import { auth } from "@clerk/nextjs/server";
import { isKnowledgeAdmin, parseKnowledgeEntryInput } from "@/lib/knowledge";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorizationError = await authorizeKnowledgeAdmin();
  if (authorizationError) return authorizationError;

  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Invalid FAQ entry ID." }, { status: 400 });
  }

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
    const result = await getDatabasePool().query(
      `UPDATE knowledge_entries
       SET question = $1, answer = $2, source_label = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING
         id,
         question,
         answer,
         source_label AS "sourceLabel",
         enabled,
         created_at AS "createdAt",
         updated_at AS "updatedAt"`,
      [input.question, input.answer, input.sourceLabel, id],
    );

    if (result.rowCount === 0) {
      return Response.json({ error: "FAQ entry not found." }, { status: 404 });
    }

    return Response.json({ entry: result.rows[0] });
  } catch (error) {
    console.error(
      "Could not update FAQ entry:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The FAQ entry could not be updated." },
      { status: 503 },
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorizationError = await authorizeKnowledgeAdmin();
  if (authorizationError) return authorizationError;

  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Invalid FAQ entry ID." }, { status: 400 });
  }

  try {
    const result = await getDatabasePool().query(
      "DELETE FROM knowledge_entries WHERE id = $1",
      [id],
    );
    if (result.rowCount === 0) {
      return Response.json({ error: "FAQ entry not found." }, { status: 404 });
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error(
      "Could not delete FAQ entry:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The FAQ entry could not be deleted." },
      { status: 503 },
    );
  }
}
