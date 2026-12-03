ALTER TABLE conversations
  ADD COLUMN user_id TEXT;

CREATE UNIQUE INDEX conversations_user_id_unique
  ON conversations (user_id)
  WHERE user_id IS NOT NULL;
