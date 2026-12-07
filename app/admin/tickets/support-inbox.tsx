"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type TicketStatus = "open" | "in_progress" | "resolved";
type Ticket = {
  id: string;
  userId: string;
  subject: string;
  requestType: "general" | "return" | "exchange";
  orderName: string | null;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  lastMessage?: string;
};
type TicketMessage = {
  id: string;
  senderRole: "customer" | "agent";
  senderUserId: string;
  content: string;
  createdAt: string;
};
type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};
type TicketDetail = {
  ticket: Ticket & { conversationId: string };
  messages: TicketMessage[];
  chatMessages: ChatMessage[];
};

async function readJson<T>(response: Response): Promise<T> {
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(result.error || "The support request could not be completed.");
  }
  return result;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function statusLabel(status: TicketStatus) {
  return status === "in_progress" ? "In progress" : status;
}

export default function SupportInbox() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [reply, setReply] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTickets = useCallback(async () => {
    const result = await readJson<{ tickets: Ticket[] }>(
      await fetch("/api/admin/tickets", { cache: "no-store" }),
    );
    setTickets(result.tickets);
    return result.tickets;
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const result = await readJson<TicketDetail>(
      await fetch(`/api/admin/tickets/${id}`, { cache: "no-store" }),
    );
    setDetail(result);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/tickets", { cache: "no-store" })
      .then((response) => readJson<{ tickets: Ticket[] }>(response))
      .then(({ tickets: loaded }) => {
        if (active) {
          setTickets(loaded);
          const requestedTicketId = new URLSearchParams(
            window.location.search,
          ).get("ticket");
          if (requestedTicketId && loaded.some((ticket) => ticket.id === requestedTicketId)) {
            setSelectedId(requestedTicketId);
          } else if (loaded.length > 0) {
            setSelectedId(loaded[0].id);
          }
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Could not load the support inbox.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadTickets]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    fetch(`/api/admin/tickets/${selectedId}`, { cache: "no-store" })
      .then((response) => readJson<TicketDetail>(response))
      .then((result) => {
        if (active) {
          setDetail(result);
          setError("");
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Could not load ticket details.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [loadDetail, selectedId]);

  async function updateStatus(status: TicketStatus) {
    if (!selectedId) return;
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await readJson<{ ticket: { id: string; status: TicketStatus } }>(
        await fetch(`/api/admin/tickets/${selectedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }),
      );
      setNotice("Ticket status updated.");
      try {
        await Promise.all([loadTickets(), loadDetail(selectedId)]);
      } catch {
        setError("Ticket status was updated, but the inbox could not be refreshed.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Ticket status could not be updated.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function sendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId) return;
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await readJson<{ success: boolean }>(
        await fetch(`/api/admin/tickets/${selectedId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: reply }),
        }),
      );
      setReply("");
      setNotice("Reply sent to the customer.");
      try {
        await Promise.all([loadTickets(), loadDetail(selectedId)]);
      } catch {
        setError("Your reply was sent, but the ticket could not be refreshed.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The reply could not be saved.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="ticket-page">
      <header className="ticket-page-header">
        <div>
          <p className="knowledge-eyebrow">NORTHSTAR SUPPORT · ADMIN</p>
          <h1>Support inbox</h1>
          <p>Review customer requests, chat context, and send a reply.</p>
        </div>
        <div className="ticket-header-actions">
          <Link className="ticket-back-link" href="/admin/knowledge">
            FAQ knowledge base
          </Link>
          <Link className="ticket-back-link" href="/">
            Back to chat
          </Link>
        </div>
      </header>

      <div className="ticket-layout ticket-layout--admin">
        <aside className="ticket-panel ticket-list-panel">
          <div className="ticket-panel-heading">
            <h2>Requests</h2>
            <span className="knowledge-count">{tickets.length}</span>
          </div>
          {isLoading ? (
            <p className="ticket-empty">Loading support requests...</p>
          ) : tickets.length === 0 ? (
            <p className="ticket-empty">There are no support requests yet.</p>
          ) : (
            <ul className="ticket-list">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <button
                    className={`ticket-list-item${selectedId === ticket.id ? " ticket-list-item--selected" : ""}`}
                    onClick={() => {
                      setDetail(null);
                      setSelectedId(ticket.id);
                      setNotice("");
                      setError("");
                    }}
                    type="button"
                  >
                    <span className="ticket-list-item-top">
                      <strong>{ticket.subject}</strong>
                      <span className="ticket-list-badges">
                        {ticket.requestType !== "general" && (
                          <span className={`ticket-type ticket-type--${ticket.requestType}`}>
                            {ticket.requestType}
                          </span>
                        )}
                        <span className={`ticket-status ticket-status--${ticket.status}`}>
                          {statusLabel(ticket.status)}
                        </span>
                      </span>
                    </span>
                    <span className="ticket-list-preview">{ticket.lastMessage || "No messages"}</span>
                    <span className="ticket-list-date">
                      Customer {ticket.userId} · {formatTime(ticket.updatedAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="ticket-panel ticket-detail-panel">
          {!selectedId ? (
            <div className="ticket-empty-state">
              <h2>Select a support request</h2>
              {error && <p className="ticket-error" role="alert">{error}</p>}
            </div>
          ) : detail?.ticket.id === selectedId ? (
            <>
              <div className="ticket-detail-heading">
                <div>
                  {detail.ticket.requestType !== "general" && (
                    <span className={`ticket-type ticket-type--${detail.ticket.requestType}`}>
                      {detail.ticket.requestType} request
                    </span>
                  )}
                  <span className={`ticket-status ticket-status--${detail.ticket.status}`}>
                    {statusLabel(detail.ticket.status)}
                  </span>
                  <h2>{detail.ticket.subject}</h2>
                  <p>Customer {detail.ticket.userId} · Opened {formatTime(detail.ticket.createdAt)}</p>
                  {detail.ticket.orderName && (
                    <p>Shopify order reference: #{detail.ticket.orderName}</p>
                  )}
                </div>
                <label className="ticket-status-control">
                  Status
                  <select
                    disabled={isSaving}
                    onChange={(event) =>
                      void updateStatus(event.target.value as TicketStatus)
                    }
                    value={detail.ticket.status}
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </label>
              </div>

              {detail.chatMessages.length > 0 && (
                <details className="ticket-context">
                  <summary>Related chat history ({detail.chatMessages.length} messages)</summary>
                  <div className="ticket-context-messages">
                    {detail.chatMessages.map((item, index) => (
                      <article key={`${item.createdAt}-${index}`}>
                        <strong>{item.role === "user" ? "Customer" : "AI assistant"}</strong>
                        <p>{item.content}</p>
                      </article>
                    ))}
                  </div>
                </details>
              )}

              {detail.ticket.requestType !== "general" && (
                <p className="ticket-policy-note">
                  Manual review only. No return approval, refund, exchange, or
                  Shopify order change is performed by this app.
                </p>
              )}

              <div className="ticket-thread" aria-live="polite">
                {detail.messages.map((item) => (
                  <article
                    className={`ticket-message ticket-message--${item.senderRole}`}
                    key={item.id}
                  >
                    <div className="ticket-message-meta">
                      <strong>{item.senderRole === "agent" ? "Support team" : "Customer"}</strong>
                      <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
                    </div>
                    <p>{item.content}</p>
                  </article>
                ))}
              </div>
              {error && <p className="ticket-error" role="alert">{error}</p>}
              {notice && <p className="ticket-notice">{notice}</p>}
              {detail.ticket.status === "resolved" ? (
                <p className="ticket-note">Reopen the request to reply to the customer.</p>
              ) : (
                <form className="ticket-reply-form" onSubmit={sendReply}>
                  <label className="sr-only" htmlFor="agent-ticket-reply">
                    Reply to customer
                  </label>
                  <textarea
                    id="agent-ticket-reply"
                    maxLength={4000}
                    onChange={(event) => setReply(event.target.value)}
                    placeholder="Write a reply..."
                    required
                    rows={3}
                    value={reply}
                  />
                  <button
                    className="ticket-primary-button"
                    disabled={isSaving || !reply.trim()}
                    type="submit"
                  >
                    {isSaving ? "Sending..." : "Send reply"}
                  </button>
                </form>
              )}
            </>
          ) : (
            <p className="ticket-empty">Loading ticket details...</p>
          )}
        </section>
      </div>
    </main>
  );
}
