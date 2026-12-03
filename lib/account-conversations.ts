import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

export async function resolveAccountConversation(
  client: PoolClient,
  userId: string,
  legacyOwnerId: string | null,
  createIfMissing: boolean,
) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    userId,
  ]);

  const accountConversation = await client.query<{ id: string }>(
    "SELECT id FROM conversations WHERE user_id = $1 FOR UPDATE",
    [userId],
  );
  const legacyConversation = legacyOwnerId
    ? await client.query<{ id: string }>(
        `SELECT id
         FROM conversations
         WHERE owner_id = $1 AND user_id IS NULL
         FOR UPDATE`,
        [legacyOwnerId],
      )
    : null;
  const accountConversationId = accountConversation.rows[0]?.id;
  const legacyConversationId = legacyConversation?.rows[0]?.id;

  if (accountConversationId && legacyConversationId) {
    if (accountConversationId !== legacyConversationId) {
      await client.query(
        "UPDATE messages SET conversation_id = $1 WHERE conversation_id = $2",
        [accountConversationId, legacyConversationId],
      );
      await client.query("DELETE FROM conversations WHERE id = $1", [
        legacyConversationId,
      ]);
      await client.query(
        "UPDATE conversations SET updated_at = NOW() WHERE id = $1",
        [accountConversationId],
      );
    }
    return accountConversationId;
  }

  if (accountConversationId) return accountConversationId;

  if (legacyConversationId) {
    await client.query(
      "UPDATE conversations SET user_id = $1, updated_at = NOW() WHERE id = $2",
      [userId, legacyConversationId],
    );
    return legacyConversationId;
  }

  if (!createIfMissing) return null;

  const newConversation = await client.query<{ id: string }>(
    `INSERT INTO conversations (id, owner_id, user_id)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [randomUUID(), randomUUID(), userId],
  );
  return newConversation.rows[0].id;
}
