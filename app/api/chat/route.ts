import Anthropic from "@anthropic-ai/sdk";

export const runtime = "nodejs";

const encoder = new TextEncoder();
const maxMessages = 24;
const maxMessageLength = 4000;

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isChatMessage(value: unknown): value is ChatMessage {
  return (
    isRecord(value) &&
    (value.role === "user" || value.role === "assistant") &&
    typeof value.content === "string" &&
    value.content.trim().length > 0 &&
    value.content.length <= maxMessageLength
  );
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "The support assistant is not configured yet. Please try again later." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (
    !isRecord(body) ||
    !Array.isArray(body.messages) ||
    body.messages.length === 0 ||
    body.messages.length > maxMessages ||
    !body.messages.every(isChatMessage)
  ) {
    return Response.json(
      { error: "Send between 1 and 24 valid messages, each up to 4,000 characters." },
      { status: 400 },
    );
  }

  const client = new Anthropic({ apiKey });

  try {
    const stream = await client.messages.create({
      model: process.env.CLAUDE_MODEL || "claude-sonnet-4-5-20250929",
      max_tokens: 900,
      system: [
        "You are Northstar's friendly, thoughtful customer-support assistant.",
        "Be concise, warm, and practical. Ask a clarifying question when needed.",
        "You do not have access to customer accounts, order systems, or internal store policies. Never claim to look up an order, issue a refund, process a return, or perform any action. Do not invent company policies, delivery dates, or product details.",
        "When a request needs account access or a specific policy, explain what information you can and cannot access, then guide the customer to check their account or contact the store's support team.",
        "Never ask for passwords, full payment-card numbers, or authentication codes.",
      ].join(" "),
      messages: body.messages,
      stream: true,
    });

    const responseStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const event of stream) {
            if (
              event.type === "content_block_delta" &&
              event.delta.type === "text_delta"
            ) {
              controller.enqueue(encoder.encode(event.delta.text));
            }
          }
          controller.close();
        } catch (error) {
          console.error(
            "Claude response stream failed:",
            error instanceof Error ? error.message : "Unknown error",
          );
          controller.error(error);
        }
      },
    });

    return new Response(responseStream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error(
      "Claude request failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "We couldn't reach the support assistant. Please try again." },
      { status: 502 },
    );
  }
}
