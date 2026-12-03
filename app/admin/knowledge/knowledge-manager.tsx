"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type KnowledgeEntry = {
  id: string;
  question: string;
  answer: string;
  sourceLabel: string;
  enabled: boolean;
};

type EntryDraft = Omit<KnowledgeEntry, "id" | "enabled">;

const emptyDraft: EntryDraft = {
  question: "",
  answer: "",
  sourceLabel: "",
};

async function fetchKnowledgeEntries() {
  const response = await fetch("/api/knowledge", { cache: "no-store" });
  const result = (await response.json()) as {
    entries?: KnowledgeEntry[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(result.error || "Could not load FAQ entries.");
  }
  return result.entries ?? [];
}

export default function KnowledgeManager() {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [draft, setDraft] = useState<EntryDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadEntries = useCallback(async () => {
    try {
      setEntries(await fetchKnowledgeEntries());
      setError("");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load FAQ entries.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchKnowledgeEntries()
      .then((loadedEntries) => {
        if (active) setEntries(loadedEntries);
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not load FAQ entries.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        editingId ? `/api/knowledge/${editingId}` : "/api/knowledge",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        },
      );
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(result.error || "The FAQ entry could not be saved.");
      }

      setDraft(emptyDraft);
      setEditingId(null);
      setNotice(editingId ? "FAQ entry updated." : "FAQ entry added.");
      await loadEntries();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The FAQ entry could not be saved.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteEntry(entry: KnowledgeEntry) {
    if (!window.confirm(`Delete “${entry.question}”?`)) return;
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/knowledge/${entry.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error || "The FAQ entry could not be deleted.");
      }
      if (editingId === entry.id) {
        setEditingId(null);
        setDraft(emptyDraft);
      }
      setNotice("FAQ entry deleted.");
      await loadEntries();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The FAQ entry could not be deleted.",
      );
    }
  }

  function editEntry(entry: KnowledgeEntry) {
    setEditingId(entry.id);
    setDraft({
      question: entry.question,
      answer: entry.answer,
      sourceLabel: entry.sourceLabel,
    });
    setNotice("");
  }

  return (
    <main className="knowledge-page">
      <header className="knowledge-header">
        <div>
          <p className="knowledge-eyebrow">NORTHSTAR SUPPORT</p>
          <h1>FAQ knowledge base</h1>
          <p>
            Add approved answers for the assistant to find and cite in customer
            chats.
          </p>
        </div>
        <div className="knowledge-header-actions">
          <Link className="ticket-back-link" href="/admin/tickets">
            Support inbox
          </Link>
          <span className="knowledge-count">
            {entries.length} {entries.length === 1 ? "entry" : "entries"}
          </span>
        </div>
      </header>

      <div className="knowledge-grid">
        <section className="knowledge-panel">
          <h2>{editingId ? "Edit FAQ" : "Add an FAQ"}</h2>
          <form className="knowledge-form" onSubmit={handleSubmit}>
            <label>
              Customer question
              <input
                maxLength={300}
                onChange={(event) =>
                  setDraft({ ...draft, question: event.target.value })
                }
                required
                value={draft.question}
              />
            </label>
            <label>
              Approved answer
              <textarea
                maxLength={6000}
                onChange={(event) =>
                  setDraft({ ...draft, answer: event.target.value })
                }
                required
                rows={7}
                value={draft.answer}
              />
            </label>
            <label>
              Source label
              <input
                maxLength={120}
                onChange={(event) =>
                  setDraft({ ...draft, sourceLabel: event.target.value })
                }
                placeholder="e.g. Returns policy"
                required
                value={draft.sourceLabel}
              />
            </label>
            {error && (
              <p className="knowledge-error" role="alert">
                {error}
              </p>
            )}
            {notice && <p className="knowledge-notice">{notice}</p>}
            <div className="knowledge-form-actions">
              <button
                className="knowledge-submit"
                disabled={isSaving}
                type="submit"
              >
                {isSaving
                  ? "Saving..."
                  : editingId
                    ? "Save changes"
                    : "Add FAQ"}
              </button>
              {editingId && (
                <button
                  className="knowledge-cancel"
                  onClick={() => {
                    setEditingId(null);
                    setDraft(emptyDraft);
                  }}
                  type="button"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="knowledge-panel">
          <h2>Approved answers</h2>
          {isLoading ? (
            <p className="knowledge-empty">Loading FAQ entries...</p>
          ) : entries.length === 0 ? (
            <p className="knowledge-empty">
              No FAQs yet. Add approved answers so the assistant can reference
              your policies and support information.
            </p>
          ) : (
            <ul className="knowledge-list">
              {entries.map((entry) => (
                <li className="knowledge-entry" key={entry.id}>
                  <div className="knowledge-entry-heading">
                    <div>
                      <h3>{entry.question}</h3>
                      <span>{entry.sourceLabel}</span>
                    </div>
                    <div className="knowledge-entry-actions">
                      <button
                        onClick={() => editEntry(entry)}
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className="knowledge-delete"
                        onClick={() => void deleteEntry(entry)}
                        type="button"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  <p>{entry.answer}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
