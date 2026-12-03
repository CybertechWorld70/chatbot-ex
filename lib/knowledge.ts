import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

export type KnowledgeEntry = {
  id: string;
  question: string;
  answer: string;
  sourceLabel: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type KnowledgeEntryInput = {
  question: string;
  answer: string;
  sourceLabel: string;
};

export function isKnowledgeAdmin(userId: string) {
  const adminUserIds = process.env.ADMIN_CLERK_USER_IDS?.split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return Boolean(adminUserIds?.includes(userId));
}

export function parseKnowledgeEntryInput(
  value: unknown,
): KnowledgeEntryInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const input = value as Record<string, unknown>;
  if (
    typeof input.question !== "string" ||
    typeof input.answer !== "string" ||
    typeof input.sourceLabel !== "string"
  ) {
    return null;
  }

  const question = input.question.trim();
  const answer = input.answer.trim();
  const sourceLabel = input.sourceLabel.trim();
  if (
    question.length === 0 ||
    question.length > 300 ||
    answer.length === 0 ||
    answer.length > 6000 ||
    sourceLabel.length === 0 ||
    sourceLabel.length > 120
  ) {
    return null;
  }

  return { question, answer, sourceLabel };
}

export async function searchKnowledgeEntries(
  pool: Pool,
  query: string,
) {
  const result = await pool.query<KnowledgeEntry>(
    `SELECT
       id,
       question,
       answer,
       source_label AS "sourceLabel",
       enabled,
       created_at AS "createdAt",
       updated_at AS "updatedAt"
     FROM knowledge_entries
     WHERE enabled
       AND search_vector @@ websearch_to_tsquery('english', $1)
     ORDER BY ts_rank(search_vector, websearch_to_tsquery('english', $1)) DESC
     LIMIT 4`,
    [query],
  );

  return result.rows;
}

export async function createKnowledgeEntry(
  pool: Pool,
  input: KnowledgeEntryInput,
) {
  const result = await pool.query<KnowledgeEntry>(
    `INSERT INTO knowledge_entries (id, question, answer, source_label)
     VALUES ($1, $2, $3, $4)
     RETURNING
       id,
       question,
       answer,
       source_label AS "sourceLabel",
       enabled,
       created_at AS "createdAt",
       updated_at AS "updatedAt"`,
    [randomUUID(), input.question, input.answer, input.sourceLabel],
  );

  return result.rows[0];
}
