"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  time: string;
};

const suggestions = [
  { icon: "↗", label: "Where is my order?" },
  { icon: "↺", label: "I'd like to make a return" },
  { icon: "✳", label: "Help me choose a product" },
];

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`brand-mark${compact ? " brand-mark--compact" : ""}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" fill="none">
        <path
          d="M18 3.5 21.7 14.3 32.5 18l-10.8 3.7L18 32.5l-3.7-10.8L3.5 18l10.8-3.7L18 3.5Z"
          fill="currentColor"
        />
        <circle cx="27.5" cy="8.5" r="2" fill="currentColor" />
      </svg>
    </span>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="m3.3 9.1 12.9-5.3-5.3 12.9-2.1-5.4-5.5-2.2Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="m8.8 11.3 3.7-3.7"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function formatTime() {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date());
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi there! 👋 I'm the Northstar support assistant. How can I make your day a little easier?",
      time: "",
    },
  ]);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const endOfMessagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  async function sendMessage(text: string) {
    const content = text.trim();
    if (!content || isSending) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      time: formatTime(),
    };
    const assistantId = crypto.randomUUID();
    const history = [...messages, userMessage];

    setMessages([
      ...history,
      { id: assistantId, role: "assistant", content: "", time: formatTime() },
    ]);
    setDraft("");
    setError("");
    setIsSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: history.map(({ role, content: messageContent }) => ({
            role,
            content: messageContent,
          })),
        }),
      });

      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error || "We couldn't send your message.");
      }

      if (!response.body) {
        throw new Error("The reply stream could not be opened. Please try again.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          const remaining = decoder.decode();
          if (remaining) {
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId
                  ? { ...message, content: message.content + remaining }
                  : message,
              ),
            );
          }
          break;
        }

        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? { ...message, content: message.content + chunk }
                : message,
            ),
          );
        }
      }
    } catch (caught) {
      setMessages((current) =>
        current.filter((message) => message.id !== assistantId),
      );
      setError(
        caught instanceof Error
          ? caught.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setIsSending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="Northstar home">
          <BrandMark compact />
          <span>northstar</span>
        </Link>
        <div className="topbar-right">
          <span className="help-label">We&apos;re here to help</span>
          <span className="topbar-divider" aria-hidden="true" />
          <span className="avatar-button" aria-hidden="true">
            J
          </span>
        </div>
      </header>

      <section className="chat-layout" aria-label="Customer support chat">
        <div className="chat-card">
          <div className="chat-header">
            <div className="support-identity">
              <span className="support-avatar">
                <BrandMark compact />
                <span className="online-indicator" />
              </span>
              <div>
                <div className="support-name-row">
                  <h1>Northstar Support</h1>
                  <span className="ai-badge">AI ASSISTANT</span>
                </div>
                <p className="support-status">
                  <span className="status-dot" />
                  Ready to help, anytime
                </p>
              </div>
            </div>
            <span className="more-button" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </div>

          <div className="conversation">
            <div className="conversation-date">
              <span />
              <p>TODAY</p>
              <span />
            </div>

            <div className="messages" aria-live="polite">
              {messages.map((message) => (
                <div
                  className={`message-row message-row--${message.role}`}
                  key={message.id}
                >
                  {message.role === "assistant" && (
                    <span className="message-avatar">
                      <BrandMark compact />
                    </span>
                  )}
                  <div className="message-content">
                    <div className="message-bubble">
                      {message.content ? (
                        message.content
                      ) : isSending ? (
                        <span className="typing-indicator" aria-label="Typing">
                          <span />
                          <span />
                          <span />
                        </span>
                      ) : null}
                    </div>
                    {message.time && (
                      <span className="message-time">{message.time}</span>
                    )}
                  </div>
                </div>
              ))}
              <div ref={endOfMessagesRef} />
            </div>

            {messages.length === 1 && (
              <div className="suggestions">
                <p className="suggestions-title">A few things I can help with</p>
                <div className="suggestion-list">
                  {suggestions.map((suggestion) => (
                    <button
                      className="suggestion-chip"
                      key={suggestion.label}
                      type="button"
                      onClick={() => void sendMessage(suggestion.label)}
                      disabled={isSending}
                    >
                      <span className="suggestion-icon" aria-hidden="true">
                        {suggestion.icon}
                      </span>
                      {suggestion.label}
                      <span className="suggestion-arrow" aria-hidden="true">
                        ↗
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="composer-area">
            <form className="composer" onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="message-input">
                Write your message
              </label>
              <input
                autoComplete="off"
                id="message-input"
                maxLength={4000}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Ask us anything..."
                value={draft}
              />
              <button
                className="send-button"
                type="submit"
                disabled={!draft.trim() || isSending}
                aria-label="Send message"
              >
                <SendIcon />
              </button>
            </form>
            <p className="composer-hint">
              Powered by AI · For your account security, never share passwords
              or payment details.
            </p>
          </div>
        </div>

        <footer className="page-footer">
          <span>Thoughtful help, whenever you need it.</span>
          <span>AI assistant · No order systems are connected</span>
        </footer>
      </section>
    </main>
  );
}
