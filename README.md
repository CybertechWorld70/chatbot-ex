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
   Shopify settings are optional until you enable order lookup; see
   [Connect Shopify order lookup](#connect-shopify-order-lookup).

3. Apply the database schema:

   ```bash
   npm run db:migrate
   ```

4. Sign in, open `/admin/knowledge`, and follow the page instructions to add
   your Clerk user ID to `ADMIN_CLERK_USER_IDS` in `.env.local`. Separate
   multiple administrator IDs with commas, then restart the server. Add
   approved question-and-answer entries with a source label. Customers can
   create and reply to support requests at `/support/tickets`; administrators
   can triage and respond at `/admin/tickets`. Return and exchange requests
   are tracked there for manual review.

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
- Shopify order lookup is read-only and matches the order email against a verified email on the signed-in Clerk account. The app does not accept an email address from chat as proof of order ownership.
- Chat history, including any order status and tracking details returned by Shopify, is saved to PostgreSQL and tied to the signed-in Clerk account. Authorized support agents can view linked chat context. Existing browser-only conversations are associated with the account at sign-in. Add request rate limiting and your organization's privacy and data-retention controls before public production use.
- FAQ answers are retrieved from enabled PostgreSQL knowledge entries and cited in chat. The assistant does not invent Northstar policies when no approved answer matches.
- Support requests, customer/agent replies, statuses, and linked chat context are stored in PostgreSQL. Reply and resolution email notifications use a durable PostgreSQL queue and Resend; see [Configure support email](#configure-support-email).
- Return and exchange requests capture an order reference and customer explanation for support-agent review. The app does not determine eligibility, approve returns, issue refunds, or modify Shopify orders.

## Configure support email

1. Create a [Resend](https://resend.com/) account, verify a sending domain, and create an API key.
2. Add these server-side values to `.env.local` and your deployment environment:

   ```dotenv
   RESEND_API_KEY=your_resend_api_key
   SUPPORT_EMAIL_FROM=Northstar Support <support@your-verified-domain.com>
   SUPPORT_NOTIFICATION_EMAIL=team@your-domain.com
   APP_URL=https://your-app-domain.com
   NOTIFICATION_CRON_SECRET=use-a-long-random-secret
   ```

   `SUPPORT_EMAIL_FROM` must use a verified Resend domain. The support team
   receives new-ticket and customer-reply notifications; customers receive
   agent-reply and resolution notifications at their verified Clerk email.
   Emails link back to the app and do not include order details or message
   contents.
3. Apply the outbox schema with `npm run db:migrate`. Ticket actions attempt
   delivery immediately. To retry queued emails after provider outages, call
   `POST /api/cron/notifications` on a schedule (for example, every five
   minutes), with `Authorization: Bearer <NOTIFICATION_CRON_SECRET>`.

## Connect Shopify order lookup

The chat can look up an order's fulfillment status, estimated delivery date,
and available tracking information. To enable it:

1. Create a Shopify app in the [Shopify Dev Dashboard](https://shopify.dev/docs/apps/build/dev-dashboard/create-apps-using-dev-dashboard),
   add the `read_orders` and `read_products` Admin API scopes, release the app
   version, and install it on your store. If the order lookup app is already
   installed, release a new version with `read_products` and approve the scope
   update in the store admin.
2. This implementation uses Shopify's client-credentials grant, which works
   when the app and store belong to the same Shopify organization. If they
   don't, the app needs a different Shopify OAuth flow.
3. Configure access to the order email field as protected customer data. Order
   lookup needs this field to verify ownership against the signed-in user's
   verified Clerk email.
4. Add the store subdomain and app credentials to `.env.local`:

   ```dotenv
   SHOPIFY_SHOP=your-store-subdomain
   SHOPIFY_CLIENT_ID=your-app-client-id
   SHOPIFY_CLIENT_SECRET=your-app-client-secret
   SHOPIFY_API_VERSION=2026-10
   ```

   Keep the client secret server-side. The app exchanges it for a short-lived
   Shopify token and refreshes that token as needed; don't paste credentials
   into chat or commit them. Restart the app after updating `.env.local`.

The `read_orders` scope covers orders from the last 60 days by default.
Looking up older orders requires Shopify's additional `read_all_orders`
permission, which this integration does not request. See Shopify's
[access-scope guide](https://shopify.dev/docs/api/usage/access-scopes) and
[client-credentials guide](https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant)
for current setup and permission details.

The `/products` page and product-search chat requests use `read_products` to
search active products published to the online store, with current price ranges
and variant availability. Results link back to the product page; inventory and
prices can change before checkout.
