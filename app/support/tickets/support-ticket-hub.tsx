"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Ticket = {
  id: string;
  subject: string;
  requestType: "general" | "return" | "exchange";
  orderName: string | null;
  status: "open" | "in_progress" | "resolved";
  createdAt: string;
  updatedAt: string;
  lastMessage?: string;
};

type TicketMessage = {
  id: string;
  senderRole: "customer" | "agent";
  content: string;
  createdAt: string;
};

type TicketDetail = {
  ticket: Ticket;
  messages: TicketMessage[];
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

function statusLabel(status: Ticket["status"]) {
  return status === "in_progress" ? "In progress" : status;
}

export default function SupportTicketHub() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [requestType, setRequestType] = useState<Ticket["requestType"]>("general");
  const [orderName, setOrderName] = useState("");
  const [reply, setReply] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTickets = useCallback(async () => {
    const result = await readJson<{ tickets: Ticket[] }>(
      await fetch("/api/tickets", { cache: "no-store" }),
    );
    setTickets(result.tickets);
    return result.tickets;
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const result = await readJson<TicketDetail>(
      await fetch(`/api/tickets/${id}`, { cache: "no-store" }),
    );
    setDetail(result);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/tickets", { cache: "no-store" })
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
            caught instanceof Error
              ? caught.message
              : "Could not load your support tickets.",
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
    fetch(`/api/tickets/${selectedId}`, { cache: "no-store" })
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
            caught instanceof Error
              ? caught.message
              : "Could not load this support ticket.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [loadDetail, selectedId]);

  async function createTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await readJson<{ ticketId: string }>(
        await fetch("/api/tickets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subject,
            message,
            requestType,
            orderName: requestType === "general" ? null : orderName,
          }),
        }),
      );
      setSubject("");
      setMessage("");
      setOrderName("");
      setDetail(null);
      setSelectedId(result.ticketId);
      setNotice("Your request has been sent to our support team.");
      try {
        await loadTickets();
      } catch {
        setError("Your request was created, but the ticket list could not be refreshed.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Your support request could not be saved.",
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
        await fetch(`/api/tickets/${selectedId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: reply }),
        }),
      );
      setReply("");
      setNotice("Your reply has been sent.");
      try {
        await Promise.all([loadTickets(), loadDetail(selectedId)]);
      } catch {
        setError("Your reply was sent, but the ticket could not be refreshed.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Your reply could not be saved.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  const selectedTicket =
    detail?.ticket.id === selectedId ? detail.ticket : undefined;
  const selectedMessages =
    detail?.ticket.id === selectedId ? detail.messages : [];

  return (
    <main className="ticket-page">
      <header className="ticket-page-header">
        <div>
          <p className="knowledge-eyebrow">NORTHSTAR SUPPORT</p>
          <h1>My support tickets</h1>
          <p>Send a request to our team and continue the conversation here.</p>
        </div>
        <Link className="ticket-back-link" href="/">
          Back to chat
        </Link>
      </header>

      <div className="ticket-layout">
        <aside className="ticket-panel ticket-list-panel">
          <div className="ticket-panel-heading">
            <h2>Your requests</h2>
            <button
              className="ticket-secondary-button"
              onClick={() => {
                setDetail(null);
                setSelectedId("");
                setNotice("");
                setError("");
              }}
              type="button"
            >
              New request
            </button>
          </div>
          {isLoading ? (
            <p className="ticket-empty">Loading your requests...</p>
          ) : tickets.length === 0 ? (
            <p className="ticket-empty">You don&apos;t have any support requests yet.</p>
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
                    <span className="ticket-list-preview">
                      {ticket.lastMessage || "No messages"}
                    </span>
                    <span className="ticket-list-date">
                      Updated {formatTime(ticket.updatedAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="ticket-panel ticket-detail-panel">
          {!selectedId ? (
            <>
              <h2>Contact our support team</h2>
              <p className="ticket-intro">
                Describe what you need help with. Your request will be linked
                to your latest chat, if you have one.
              </p>
              <form className="ticket-form" onSubmit={createTicket}>
                <label>
                  Request type
                  <select
                    onChange={(event) => {
                      const nextType = event.target.value as Ticket["requestType"];
                      setRequestType(nextType);
                      if (nextType === "general") setOrderName("");
                    }}
                    value={requestType}
                  >
                    <option value="general">General support</option>
                    <option value="return">Request a return</option>
                    <option value="exchange">Request an exchange</option>
                  </select>
                </label>
                <label>
                  Subject
                  <input
                    maxLength={160}
                    onChange={(event) => setSubject(event.target.value)}
                    required
                    value={subject}
                  />
                </label>
                {requestType !== "general" && (
                  <>
                    <label>
                      Shopify order number
                      <input
                        autoComplete="off"
                        maxLength={81}
                        onChange={(event) => setOrderName(event.target.value)}
                        placeholder="e.g. #1001"
                        required
                        value={orderName}
                      />
                    </label>
                    <div className="ticket-policy-note">
                      <strong>What happens next?</strong>
                      <p>
                        Our team will review your request and contact you here.
                        This does not automatically approve a return, issue a
                        refund, or change your order.
                      </p>
                      <Link href="/" target="_blank">
                        Check the approved return policy in chat
                      </Link>
                    </div>
                  </>
                )}
                <label>
                  {requestType === "return" || requestType === "exchange"
                    ? "Tell us which items and why you’re requesting this"
                    : "How can we help?"}
                  <textarea
                    maxLength={4000}
                    onChange={(event) => setMessage(event.target.value)}
                    required
                    rows={6}
                    value={message}
                  />
                </label>
                <p className="ticket-note">
                  Replies from our team will appear here. Email notifications
                  are sent when enabled.
                </p>
                {error && <p className="ticket-error" role="alert">{error}</p>}
                {notice && <p className="ticket-notice">{notice}</p>}
                <button className="ticket-primary-button" disabled={isSaving} type="submit">
                  {isSaving ? "Sending..." : "Send support request"}
                </button>
              </form>
            </>
          ) : selectedTicket ? (
            <>
              <div className="ticket-detail-heading">
                <div>
                  {selectedTicket.requestType !== "general" && (
                    <span className={`ticket-type ticket-type--${selectedTicket.requestType}`}>
                      {selectedTicket.requestType} request
                    </span>
                  )}
                  <span className={`ticket-status ticket-status--${selectedTicket.status}`}>
                    {statusLabel(selectedTicket.status)}
                  </span>
                  <h2>{selectedTicket.subject}</h2>
                  <p>Opened {formatTime(selectedTicket.createdAt)}</p>
                  {selectedTicket.orderName && (
                    <p>Order reference: #{selectedTicket.orderName}</p>
                  )}
                </div>
              </div>
              <div className="ticket-thread" aria-live="polite">
                {selectedMessages.map((item) => (
                  <article
                    className={`ticket-message ticket-message--${item.senderRole}`}
                    key={item.id}
                  >
                    <div className="ticket-message-meta">
                      <strong>{item.senderRole === "agent" ? "Support team" : "You"}</strong>
                      <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
                    </div>
                    <p>{item.content}</p>
                  </article>
                ))}
              </div>
              {error && <p className="ticket-error" role="alert">{error}</p>}
              {notice && <p className="ticket-notice">{notice}</p>}
              {selectedTicket.status === "resolved" ? (
                <p className="ticket-note">
                  This request is resolved. Start a new request if you need more help.
                </p>
              ) : (
                <form className="ticket-reply-form" onSubmit={sendReply}>
                  <label className="sr-only" htmlFor="ticket-reply">
                    Reply to support
                  </label>
                  <textarea
                    id="ticket-reply"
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
            <p className="ticket-empty">Loading ticket...</p>
          )}
        </section>
      </div>
    </main>
  );
}
