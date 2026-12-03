import { auth } from "@clerk/nextjs/server";
import {
  createShopifyProductSearchQuery,
  isShopifyConfigured,
  searchShopifyProducts,
  ShopifyIntegrationError,
} from "@/lib/shopify";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json(
      { error: "Sign in to browse the product catalog." },
      { status: 401 },
    );
  }

  const searchText = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!searchText || searchText.length > 100) {
    return Response.json(
      { error: "Search with a product name or category (up to 100 characters)." },
      { status: 400 },
    );
  }

  const searchQuery = createShopifyProductSearchQuery(searchText);
  if (!searchQuery) {
    return Response.json(
      { error: "Include a product name, category, color, or style to search." },
      { status: 400 },
    );
  }
  if (!isShopifyConfigured()) {
    return Response.json(
      { error: "The Shopify catalog is not configured yet." },
      { status: 503 },
    );
  }

  try {
    const products = await searchShopifyProducts(searchQuery);
    return Response.json({ products });
  } catch (error) {
    console.error(
      "Shopify product search failed:",
      error instanceof ShopifyIntegrationError ? error.code : "Unexpected error",
    );
    return Response.json(
      { error: "The Shopify product catalog is temporarily unavailable." },
      { status: 503 },
    );
  }
}
