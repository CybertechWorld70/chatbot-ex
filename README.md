# Northstar Customer Support Chatbot

A responsive customer-support chat app built with Next.js, React, TypeScript, Clerk, PostgreSQL, and Groq. Replies stream from Groq through a server-side API route, so the Groq API key never reaches the browser.

## Requirements

- Node.js 20.9 or later
- A Groq API key
- A PostgreSQL database
- A Clerk development instance

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Initialize Clerk for local development:

   ```bash
   npx -y clerk@latest init --accountless --no-skills --yes
   ```

   The CLI writes development keys to `.env.local`. Then add your Groq API key
   and PostgreSQL connection string to the same file:

   ```dotenv
   GROQ_API_KEY=your_groq_api_key
   DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
   ```

   Optionally set `GROQ_MODEL` to a model available to your Groq account. The default is `openai/gpt-oss-20b`.

3. Apply the database schema:

   ```bash
   npm run db:migrate
   ```

4. Sign in, open `/admin/knowledge`, and follow the page instructions to add
   your Clerk user ID to `ADMIN_CLERK_USER_IDS` in `.env.local`. Separate
   multiple administrator IDs with commas, then restart the server. Add
   approved question-and-answer entries with a source label. Customers can
   create and reply to support requests at `/support/tickets`; administrators
   can triage and respond at `/admin/tickets`.

5. Start the development server:

   ```bash
   npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000).

## Scripts

- `npm run dev` — start the development server
- `npm run build` — create a production build
- `npm start` — serve the production build
- `npm run db:migrate` — apply pending PostgreSQL migrations
- `npm run lint` — run ESLint
- `npm run typecheck` — run the TypeScript checker

## Safety and integration notes

- Keep `GROQ_API_KEY`, `CLERK_SECRET_KEY`, and `DATABASE_URL` in `.env.local` or your deployment provider's server-side environment settings. Never commit them or expose them in a `NEXT_PUBLIC_` variable; Clerk's publishable key is designed to be public. Use your own linked Clerk application keys for production, not accountless development keys.
- The assistant has no access to customer records, order systems, product catalogs, or company policies. Connect trusted data sources and define real support policies before using it with customers.
- Chat history is saved to PostgreSQL and tied to the signed-in Clerk account. Existing browser-only conversations are associated with the account at sign-in. Add request rate limiting and your organization's privacy and data-retention controls before public production use.
- FAQ answers are retrieved from enabled PostgreSQL knowledge entries and cited in chat. The assistant does not invent Northstar policies when no approved answer matches.
- Support requests, customer/agent replies, statuses, and linked chat context are stored in PostgreSQL. Replies are available in the in-app ticket pages; email notifications and external ticketing integrations are not configured.
