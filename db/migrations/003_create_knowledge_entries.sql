CREATE TABLE knowledge_entries (
  id UUID PRIMARY KEY,
  question TEXT NOT NULL CHECK (char_length(question) BETWEEN 1 AND 300),
  answer TEXT NOT NULL CHECK (char_length(answer) BETWEEN 1 AND 6000),
  source_label TEXT NOT NULL CHECK (char_length(source_label) BETWEEN 1 AND 120),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', question), 'A') ||
    setweight(to_tsvector('english', answer), 'B') ||
    setweight(to_tsvector('english', source_label), 'C')
  ) STORED
);

CREATE INDEX knowledge_entries_search_idx
  ON knowledge_entries USING GIN (search_vector);
