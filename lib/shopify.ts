const defaultApiVersion = "2026-10";

type ShopifyOrder = {
  name: string;
  email: string | null;
  createdAt: string;
  displayFulfillmentStatus: string;
  fulfillments: Array<{
    estimatedDeliveryAt: string | null;
    trackingInfo: Array<{
      company: string | null;
      number: string | null;
      url: string | null;
    }>;
  }>;
};

type ShopifyTokenResponse = {
  access_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
};

type ShopifyTokenCache = {
  accessToken: string;
  expiresAt: number;
  scopes: string[];
  shop: string;
  clientId: string;
};

type ShopifyGlobal = typeof globalThis & {
  northstarShopifyTokenCache?: ShopifyTokenCache;
  northstarShopifyTokenRequest?: Promise<string>;
};

type ShopifyConfig = {
  shop: string;
  clientId: string;
  clientSecret: string;
  apiVersion: string;
};

export type ShopifyProduct = {
  title: string;
  onlineStoreUrl: string;
  priceRangeV2: {
    minVariantPrice: { amount: string; currencyCode: string };
    maxVariantPrice: { amount: string; currencyCode: string };
  };
  variants: {
    pageInfo: { hasNextPage: boolean };
    nodes: Array<{
      title: string;
      price: string;
      availableForSale: boolean;
    }>;
  };
};

type ShopifyProductResponseNode = Omit<ShopifyProduct, "onlineStoreUrl"> & {
  onlineStoreUrl: string | null;
};

type ShopifyProductResponse = {
  products?: {
    nodes?: ShopifyProductResponseNode[];
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isShopifyOrder(value: unknown): value is ShopifyOrder {
  if (!isRecord(value) || !Array.isArray(value.fulfillments)) return false;
  return (
    typeof value.name === "string" &&
    (typeof value.email === "string" || value.email === null) &&
    typeof value.createdAt === "string" &&
    typeof value.displayFulfillmentStatus === "string" &&
    value.fulfillments.every(
      (fulfillment) =>
        isRecord(fulfillment) &&
        (typeof fulfillment.estimatedDeliveryAt === "string" ||
          fulfillment.estimatedDeliveryAt === null) &&
        Array.isArray(fulfillment.trackingInfo) &&
        fulfillment.trackingInfo.every(
          (tracking) =>
            isRecord(tracking) &&
            (typeof tracking.company === "string" || tracking.company === null) &&
            (typeof tracking.number === "string" || tracking.number === null) &&
            (typeof tracking.url === "string" || tracking.url === null),
        ),
    )
  );
}

type ShopifyLookupIntent =
  | { kind: "ask_for_order_number" }
  | { kind: "lookup"; orderName: string };

export class ShopifyIntegrationError extends Error {
  readonly code: "configuration" | "token" | "request" | "response";

  constructor(
    code: "configuration" | "token" | "request" | "response",
  ) {
    super(`Shopify integration error: ${code}`);
    this.name = "ShopifyIntegrationError";
    this.code = code;
  }
}

const shopifyGlobal = globalThis as ShopifyGlobal;

export function isShopifyConfigured() {
  return Boolean(
    process.env.SHOPIFY_SHOP &&
      process.env.SHOPIFY_CLIENT_ID &&
      process.env.SHOPIFY_CLIENT_SECRET,
  );
}

function getShopifyConfig(): ShopifyConfig {
  const shop = process.env.SHOPIFY_SHOP?.trim().toLowerCase();
  const clientId = process.env.SHOPIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
  const apiVersion = process.env.SHOPIFY_API_VERSION?.trim() || defaultApiVersion;

  if (!shop || !clientId || !clientSecret?.trim()) {
    throw new ShopifyIntegrationError("configuration");
  }
  if (
    !/^[a-z0-9][a-z0-9-]*$/.test(shop) ||
    !/^[\w.-]+$/.test(clientId) ||
    !/^(20\d{2})-(01|04|07|10)$/.test(apiVersion)
  ) {
    throw new ShopifyIntegrationError("configuration");
  }

  return { shop, clientId, clientSecret, apiVersion };
}

async function requestShopifyToken(config: ShopifyConfig) {
  let response: Response;
  try {
    response = await fetch(
      `https://${config.shop}.myshopify.com/admin/oauth/access_token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: config.clientId,
          client_secret: config.clientSecret,
        }),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      },
    );
  } catch {
    throw new ShopifyIntegrationError("token");
  }

  if (!response.ok) {
    throw new ShopifyIntegrationError("token");
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new ShopifyIntegrationError("token");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ShopifyIntegrationError("token");
  }
  const result = parsed as ShopifyTokenResponse;
  const grantedScopes =
    typeof result.scope === "string"
      ? result.scope.split(/[,\s]+/).filter(Boolean)
      : [];
  if (
    typeof result.access_token !== "string" ||
    typeof result.expires_in !== "number" ||
    result.expires_in <= 0 ||
    grantedScopes.length === 0
  ) {
    throw new ShopifyIntegrationError("token");
  }

  shopifyGlobal.northstarShopifyTokenCache = {
    accessToken: result.access_token,
    expiresAt: Date.now() + result.expires_in * 1000,
    scopes: grantedScopes,
    shop: config.shop,
    clientId: config.clientId,
  };
  return result.access_token;
}

async function getShopifyAccessToken(
  config: ShopifyConfig,
  requiredScope: "read_orders" | "read_products",
) {
  const cached = shopifyGlobal.northstarShopifyTokenCache;
  if (
    cached &&
    Date.now() < cached.expiresAt - 60_000 &&
    cached.shop === config.shop &&
    cached.clientId === config.clientId &&
    cached.scopes.includes(requiredScope)
  ) {
    return cached.accessToken;
  }
  if (shopifyGlobal.northstarShopifyTokenRequest) {
    return shopifyGlobal.northstarShopifyTokenRequest;
  }

  const tokenRequest = requestShopifyToken(config);
  shopifyGlobal.northstarShopifyTokenRequest = tokenRequest;
  try {
    const token = await tokenRequest;
    const refreshedCache = shopifyGlobal.northstarShopifyTokenCache;
    if (
      !refreshedCache ||
      refreshedCache.shop !== config.shop ||
      refreshedCache.clientId !== config.clientId ||
      !refreshedCache.scopes.includes(requiredScope)
    ) {
      throw new ShopifyIntegrationError("token");
    }
    return token;
  } finally {
    if (shopifyGlobal.northstarShopifyTokenRequest === tokenRequest) {
      delete shopifyGlobal.northstarShopifyTokenRequest;
    }
  }
}

function normalizeOrderName(value: string) {
  return value.trim().replace(/^#/, "").toLowerCase();
}

export function getShopifyOrderLookupIntent(
  message: string,
  history: Array<{ role: "user" | "assistant"; content: string }>,
): ShopifyLookupIntent | null {
  const mentionsOrder = /\b(?:order|tracking|shipment)\b/i.test(message);
  const previousMessage = history.length > 1 ? history[history.length - 2] : null;
  const isOrderNumberFollowUp =
    previousMessage?.role === "assistant" &&
    /\bshopify order number\b/i.test(previousMessage.content);

  if (!mentionsOrder && !isOrderNumberFollowUp) return null;

  const patterns = [
    /#\s*([a-z0-9][a-z0-9-]{0,39})\b/i,
    /\border(?:\s+(?:number|no\.?))?\s+(?:is\s+)?#?([a-z0-9][a-z0-9-]{0,39})\b/i,
  ];
  let orderName: string | null = null;
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (match && /\d/.test(match[1])) {
      orderName = match[1];
      break;
    }
  }

  if (
    !orderName &&
    isOrderNumberFollowUp &&
    /^\s*#?\s*\d{2,40}\s*[.!?]?\s*$/.test(message)
  ) {
    orderName = message.trim().replace(/^#/, "").replace(/[.!?]+$/, "").trim();
  }

  return orderName
    ? { kind: "lookup", orderName }
    : { kind: "ask_for_order_number" };
}

async function executeShopifyGraphQL<TData>(
  config: ShopifyConfig,
  requiredScope: "read_orders" | "read_products",
  query: string,
  variables: Record<string, string>,
) {
  const accessToken = await getShopifyAccessToken(config, requiredScope);
  let response: Response;
  try {
    response = await fetch(
      `https://${config.shop}.myshopify.com/admin/api/${config.apiVersion}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": accessToken,
        },
        body: JSON.stringify({
          query,
          variables,
        }),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      },
    );
  } catch {
    throw new ShopifyIntegrationError("request");
  }

  if (!response.ok) {
    throw new ShopifyIntegrationError("request");
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new ShopifyIntegrationError("response");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ShopifyIntegrationError("response");
  }
  const result = parsed as {
    data?: unknown;
    errors?: unknown;
  };
  if (
    (result.errors !== undefined &&
      (!Array.isArray(result.errors) || result.errors.length > 0)) ||
    !isRecord(result.data)
  ) {
    throw new ShopifyIntegrationError("response");
  }
  return result.data as TData;
}

async function fetchOrders(config: ShopifyConfig, orderName: string) {
  const data = await executeShopifyGraphQL<{
    orders?: { nodes?: unknown[] };
  }>(
    config,
    "read_orders",
    `query OrderLookup($query: String!) {
      orders(first: 10, query: $query) {
        nodes {
          name
          email
          createdAt
          displayFulfillmentStatus
          fulfillments(first: 5) {
            estimatedDeliveryAt
            trackingInfo {
              company
              number
              url
            }
          }
        }
      }
    }`,
    { query: `name:${orderName}` },
  );
  const orders = data.orders?.nodes;
  if (!Array.isArray(orders) || !orders.every(isShopifyOrder)) {
    throw new ShopifyIntegrationError("response");
  }
  return orders;
}

export async function lookupShopifyOrder(
  orderName: string,
  verifiedEmailAddresses: string[],
) {
  const config = getShopifyConfig();
  const normalizedEmails = new Set(
    verifiedEmailAddresses.map((email) => email.trim().toLowerCase()),
  );
  if (normalizedEmails.size === 0) return null;

  const orders = await fetchOrders(config, orderName);
  return (
    orders.find(
      (order) =>
        normalizeOrderName(order.name) === normalizeOrderName(orderName) &&
        typeof order.email === "string" &&
        normalizedEmails.has(order.email.trim().toLowerCase()),
    ) ?? null
  );
}

const productSearchStopWords = new Set([
  "a",
  "about",
  "an",
  "and",
  "are",
  "available",
  "availability",
  "below",
  "can",
  "catalog",
  "choose",
  "do",
  "for",
  "find",
  "have",
  "help",
  "i",
  "in",
  "is",
  "looking",
  "me",
  "of",
  "on",
  "please",
  "product",
  "products",
  "recommend",
  "search",
  "sell",
  "show",
  "stock",
  "size",
  "suggest",
  "the",
  "than",
  "to",
  "under",
  "want",
  "what",
  "with",
  "over",
  "less",
  "more",
  "above",
  "you",
]);

export function createShopifyProductSearchQuery(input: string) {
  const searchText = input
    .replace(
      /\b(?:under|below|less than|over|above|more than)\s*\$?\s*\d{1,6}(?:\.\d{1,2})?\b/gi,
      " ",
    )
    .replace(/\$?\d{1,6}(?:\.\d{1,2})?\b/g, " ");
  const words = searchText.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
  const terms = [...new Set(words)].filter(
    (word) => word.length > 1 && !productSearchStopWords.has(word),
  );
  if (terms.length === 0) return null;

  const priceLimitMatch = input.match(
    /\b(?:under|below|less than)\s*\$?\s*(\d{1,6}(?:\.\d{1,2})?)/i,
  );
  const minimumPriceMatch = input.match(
    /\b(?:over|above|more than)\s*\$?\s*(\d{1,6}(?:\.\d{1,2})?)/i,
  );
  const priceFilter = priceLimitMatch
    ? ` price:<=${Number(priceLimitMatch[1])}`
    : minimumPriceMatch
      ? ` price:>=${Number(minimumPriceMatch[1])}`
      : "";

  return [
    "status:active",
    "published_status:published",
    ...terms.slice(0, 5).map((term) => `title:${term}`),
  ].join(" ") + priceFilter;
}

export function isShopifyProductSearchRequest(message: string) {
  return /\b(?:product|products|catalog|in stock|available|sell|recommend|suggest|looking for|shop for|buy|find me|do you have|show me)\b/i.test(
    message,
  );
}

export function formatShopifyProductReply(products: ShopifyProduct[]) {
  if (products.length === 0) {
    return "I couldn't find published products matching that description. Try a different name or category, or contact Northstar Support.";
  }

  const productDetails = products.map((product) => {
    const minAmount = Number(product.priceRangeV2.minVariantPrice.amount);
    const maxAmount = Number(product.priceRangeV2.maxVariantPrice.amount);
    const currency = product.priceRangeV2.minVariantPrice.currencyCode;
    const price =
      Number.isFinite(minAmount) && Number.isFinite(maxAmount)
        ? minAmount === maxAmount
          ? `${minAmount.toFixed(2)} ${currency}`
          : `${minAmount.toFixed(2)}-${maxAmount.toFixed(2)} ${currency}`
        : "Price listed in store";
    const availableVariants = product.variants.nodes.filter(
      (variant) => variant.availableForSale,
    );
    const availability = availableVariants.length
      ? "available to purchase"
      : product.variants.pageInfo.hasNextPage
        ? "check the store for current availability"
        : "currently unavailable";
    return `${product.title} — ${price}; ${availability}. ${product.onlineStoreUrl}`;
  });
  return `Here are matching products from the store:\n${productDetails.join("\n")}\n\nAvailability and prices can change; confirm them on the product page before ordering.`;
}

function isShopifyProduct(
  value: unknown,
): value is ShopifyProductResponseNode {
  if (!isRecord(value) || typeof value.title !== "string") return false;
  if (
    typeof value.onlineStoreUrl !== "string" &&
    value.onlineStoreUrl !== null
  ) {
    return false;
  }
  if (!isRecord(value.priceRangeV2) || !isRecord(value.variants)) return false;

  const minPrice = value.priceRangeV2.minVariantPrice;
  const maxPrice = value.priceRangeV2.maxVariantPrice;
  const variants = value.variants.nodes;
  const pageInfo = value.variants.pageInfo;
  const isPrice = (price: unknown) =>
    isRecord(price) &&
    typeof price.amount === "string" &&
    typeof price.currencyCode === "string";

  return (
    isPrice(minPrice) &&
    isPrice(maxPrice) &&
    isRecord(pageInfo) &&
    typeof pageInfo.hasNextPage === "boolean" &&
    Array.isArray(variants) &&
    variants.every(
      (variant) =>
        isRecord(variant) &&
        typeof variant.title === "string" &&
        typeof variant.price === "string" &&
        typeof variant.availableForSale === "boolean",
    )
  );
}

export async function searchShopifyProducts(searchQuery: string) {
  const config = getShopifyConfig();
  const data = await executeShopifyGraphQL<ShopifyProductResponse>(
    config,
    "read_products",
    `query ProductSearch($query: String!) {
      products(first: 10, query: $query) {
        nodes {
          title
          onlineStoreUrl
          priceRangeV2 {
            minVariantPrice {
              amount
              currencyCode
            }
            maxVariantPrice {
              amount
              currencyCode
            }
          }
          variants(first: 100) {
            nodes {
              title
              price
              availableForSale
            }
            pageInfo {
              hasNextPage
            }
          }
        }
      }
    }`,
    { query: searchQuery },
  );

  const products = data.products?.nodes;
  if (!Array.isArray(products) || !products.every(isShopifyProduct)) {
    throw new ShopifyIntegrationError("response");
  }

  return products
    .map((product): ShopifyProduct | null => {
      if (!product.onlineStoreUrl) return null;
      try {
        const url = new URL(product.onlineStoreUrl);
        if (url.protocol !== "https:") return null;
        return { ...product, onlineStoreUrl: url.toString() };
      } catch {
        return null;
      }
    })
    .filter((product): product is ShopifyProduct => product !== null)
    .slice(0, 6);
}

const fulfillmentLabels: Record<string, string> = {
  FULFILLED: "fulfilled",
  FULFILLMENT_NOT_REQUIRED: "fulfillment not required",
  IN_PROGRESS: "being prepared for shipment",
  ON_HOLD: "on hold",
  OPEN: "not yet fulfilled",
  PARTIALLY_FULFILLED: "partially fulfilled",
  PENDING_FULFILLMENT: "waiting for fulfillment",
  REQUEST_DECLINED: "fulfillment request declined",
  RESTOCKED: "restocked",
  SCHEDULED: "scheduled for fulfillment",
  UNFULFILLED: "not yet shipped",
};

function formatDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(date);
}

function cleanDisplayText(value: string | null, maxLength: number) {
  return value?.replace(/[\r\n\t]/g, " ").trim().slice(0, maxLength) || null;
}

function getSafeTrackingUrl(value: string | null) {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function formatShopifyOrderReply(order: ShopifyOrder) {
  const fulfillmentStatus =
    fulfillmentLabels[order.displayFulfillmentStatus] ?? "unavailable";
  const createdAt = formatDate(order.createdAt);
  const lines = [
    `I found order ${order.name}. Its current fulfillment status is ${fulfillmentStatus}.`,
  ];
  if (createdAt) lines.push(`It was placed on ${createdAt}.`);

  const estimatedDelivery = order.fulfillments
    .map((fulfillment) => formatDate(fulfillment.estimatedDeliveryAt))
    .find((date): date is string => Boolean(date));
  if (estimatedDelivery) {
    lines.push(`The current estimated delivery date is ${estimatedDelivery}.`);
  }

  const trackingEntries = order.fulfillments
    .flatMap((fulfillment) =>
      fulfillment.trackingInfo.map((tracking) => ({
        company: cleanDisplayText(tracking.company, 100),
        number: cleanDisplayText(tracking.number, 100),
        url: getSafeTrackingUrl(tracking.url),
      })),
    )
    .filter((tracking) => tracking.number || tracking.url);
  for (const tracking of trackingEntries) {
    if (tracking.number) {
      const carrier = tracking.company ? ` (${tracking.company})` : "";
      lines.push(`Tracking number${carrier}: ${tracking.number}.`);
    }
    if (tracking.url) lines.push(`Tracking link: ${tracking.url}`);
  }
  if (trackingEntries.length === 0) {
    lines.push("Tracking information is not available yet.");
  }
  return lines.join("\n");
}
