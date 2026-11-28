# Northstar Customer Support Chatbot

A responsive customer-support chat app built with Next.js, React, TypeScript, and Claude. Replies stream from Claude through a server-side API route, so the Anthropic API key never reaches the browser.

## Requirements

- Node.js 20.9 or later
- An Anthropic API key

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and add your Anthropic API key:

   ```dotenv
   ANTHROPIC_API_KEY=your_anthropic_api_key
   ```

   Optionally set `CLAUDE_MODEL` to a model available to your Anthropic account.

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000).

## Scripts

- `npm run dev` — start the development server
- `npm run build` — create a production build
- `npm start` — serve the production build
- `npm run lint` — run ESLint
- `npm run typecheck` — run the TypeScript checker

## Safety and integration notes

- Keep `ANTHROPIC_API_KEY` in `.env.local` or your deployment provider's server-side environment settings. Never commit it or expose it in a `NEXT_PUBLIC_` variable.
- The assistant has no access to customer records, order systems, product catalogs, or company policies. Connect trusted data sources and define real support policies before using it with customers.
- The server validates message roles, history length, and message size. For a public production deployment, add authentication, request rate limiting, and your organization's privacy and data-retention controls.
