"use client";

import { UserButton, useAuth } from "@clerk/nextjs";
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

function formatTime(date = new Date()) {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function createWelcomeMessage(): Message {
  return {
    id: "welcome",
    role: "assistant",
    content:
      "Hi there! 👋 I'm the Northstar support assistant. How can I make your day a little easier?",
    time: "",
  };
}

const welcomeMessages = [createWelcomeMessage()];

export default function Home() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [conversation, setConversation] = useState<{
    userId: string;
    messages: Message[];
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [errorState, setErrorState] = useState<{
    userId: string;
    message: string;
  } | null>(null);
  const endOfMessagesRef = useRef<HTMLDivElement>(null);
  const messages =
    conversation && conversation.userId === userId
      ? conversation.messages
      : welcomeMessages;
  const error =
    errorState && errorState.userId === userId ? errorState.message : "";
  const isLoadingHistory =
    !isLoaded ||
    (Boolean(isSignedIn) && (!userId || conversation?.userId !== userId));

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId) return;

    const signedInUserId = userId;
    let active = true;

    async function loadConversation() {
      try {
        const response = await fetch("/api/conversations", {
          cache: "no-store",
        });
        if (!response.ok) {
          const result = (await response.json()) as { error?: string };
          throw new Error(result.error || "We couldn't load your chat history.");
        }

        const result = (await response.json()) as {
          messages: Array<{
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
          }>;
        };
        if (active) {
          setConversation({
            userId: signedInUserId,
            messages:
              result.messages.length > 0
                ? result.messages.map((message) => ({
                  id: message.id,
                  role: message.role,
                  content: message.content,
                  time: formatTime(new Date(message.createdAt)),
                }))
                : [createWelcomeMessage()],
          });
        }
      } catch (caught) {
        if (active) {
          setConversation({
            userId: signedInUserId,
            messages: [createWelcomeMessage()],
          });
          setErrorState({
            userId: signedInUserId,
            message:
              caught instanceof Error
                ? caught.message
                : "We couldn't load your chat history.",
          });
        }
      }
    }

    void loadConversation();
    return () => {
      active = false;
    };
  }, [isLoaded, isSignedIn, userId]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  async function sendMessage(text: string) {
    const content = text.trim();
    if (!content || !isSignedIn || !userId || isSending || isLoadingHistory) {
      return;
    }

    const activeUserId = userId;
    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      time: formatTime(),
    };
    const assistantId = crypto.randomUUID();

    setConversation((current) => ({
      userId: activeUserId,
      messages: [
        ...(current?.userId === activeUserId
          ? current.messages
          : [createWelcomeMessage()]),
        userMessage,
        { id: assistantId, role: "assistant", content: "", time: formatTime() },
      ],
    }));
    setDraft("");
    setErrorState(null);
    setIsSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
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
            setConversation((current) =>
              current?.userId === activeUserId
                ? {
                    ...current,
                    messages: current.messages.map((message) =>
                      message.id === assistantId
                        ? { ...message, content: message.content + remaining }
                        : message,
                    ),
                  }
                : current,
            );
          }
          break;
        }

        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          setConversation((current) =>
            current?.userId === activeUserId
              ? {
                  ...current,
                  messages: current.messages.map((message) =>
                    message.id === assistantId
                      ? { ...message, content: message.content + chunk }
                      : message,
                  ),
                }
              : current,
          );
        }
      }
    } catch (caught) {
      setConversation((current) =>
        current?.userId === activeUserId
          ? {
              ...current,
              messages: current.messages.filter(
                (message) => message.id !== assistantId,
              ),
            }
          : current,
      );
      setErrorState({
        userId: activeUserId,
        message:
          caught instanceof Error
            ? caught.message
            : "Something went wrong. Please try again.",
      });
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
          {isLoaded && isSignedIn ? (
            <>
              <Link className="auth-link" href="/products">
                Products
              </Link>
              <Link className="auth-link" href="/support/tickets">
                My support
              </Link>
              <UserButton />
            </>
          ) : isLoaded ? (
            <div className="auth-links">
              <Link className="auth-link" href="/sign-in">
                Sign in
              </Link>
              <Link className="auth-link auth-link--primary" href="/sign-up">
                Sign up
              </Link>
            </div>
          ) : null}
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
            <Link className="handoff-link" href="/support/tickets">
              Talk to a person
            </Link>
          </div>

          <div className="conversation">
            {isLoaded && !isSignedIn ? (
              <div className="auth-prompt">
                <h2>Sign in to chat</h2>
                <p>
                  Your conversations are saved to your account so you can pick
                  up where you left off on any device.
                </p>
                <Link className="auth-link auth-link--primary" href="/sign-in">
                  Sign in
                </Link>
              </div>
            ) : (
              <>
                <div className="conversation-date">
                  <span />
                  <p>CHAT HISTORY</p>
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
                            <span
                              className="typing-indicator"
                              aria-label="Typing"
                            >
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
                    <p className="suggestions-title">
                      A few things I can help with
                    </p>
                    <div className="suggestion-list">
                      {suggestions.map((suggestion) => (
                        <button
                          className="suggestion-chip"
                          key={suggestion.label}
                          type="button"
                          onClick={() => void sendMessage(suggestion.label)}
                          disabled={isSending || isLoadingHistory}
                        >
                          <span
                            className="suggestion-icon"
                            aria-hidden="true"
                          >
                            {suggestion.icon}
                          </span>
                          {suggestion.label}
                          <span
                            className="suggestion-arrow"
                            aria-hidden="true"
                          >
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
              </>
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
                disabled={!isLoaded || !isSignedIn}
                value={draft}
              />
              <button
                className="send-button"
                type="submit"
                disabled={
                  !draft.trim() ||
                  !isLoaded ||
                  !isSignedIn ||
                  isSending ||
                  isLoadingHistory
                }
                aria-label="Send message"
              >
                <SendIcon />
              </button>
            </form>
            <p className="composer-hint">
              {isSignedIn
                ? "Powered by AI · For your account security, never share passwords or payment details."
                : "Sign in to start chatting and save your history."}
            </p>
          </div>
        </div>

        <footer className="page-footer">
          <span>Thoughtful help, whenever you need it.</span>
          <span>AI assistant · Shopify lookup when configured</span>
        </footer>
      </section>
    </main>
  );
}
