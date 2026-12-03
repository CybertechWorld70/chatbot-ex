"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import type { ShopifyProduct } from "@/lib/shopify";

function formatPriceRange(product: ShopifyProduct) {
  const { minVariantPrice, maxVariantPrice } = product.priceRangeV2;
  const min = Number(minVariantPrice.amount);
  const max = Number(maxVariantPrice.amount);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return "Price unavailable";

  try {
    const formatter = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: minVariantPrice.currencyCode,
    });
    const formattedMin = formatter.format(min);
    return min === max
      ? formattedMin
      : `${formattedMin} - ${formatter.format(max)}`;
  } catch {
    return `${minVariantPrice.amount} ${minVariantPrice.currencyCode}`;
  }
}

async function readProductResponse(response: Response) {
  const result = (await response.json()) as {
    products?: ShopifyProduct[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(result.error || "The product search could not be completed.");
  }
  return result.products ?? [];
}

export default function ShopifyProductCatalog() {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ShopifyProduct[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSearching(true);
    setError("");
    setHasSearched(true);
    try {
      const params = new URLSearchParams({ q: query });
      setProducts(
        await readProductResponse(
          await fetch(`/api/products?${params.toString()}`, { cache: "no-store" }),
        ),
      );
    } catch (caught) {
      setProducts([]);
      setError(
        caught instanceof Error
          ? caught.message
          : "The product search could not be completed.",
      );
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <main className="product-page">
      <header className="product-page-header">
        <div>
          <p className="knowledge-eyebrow">NORTHSTAR SHOP</p>
          <h1>Find a product</h1>
          <p>Search products currently published in our online store.</p>
        </div>
        <div className="product-header-links">
          <Link className="ticket-back-link" href="/">
            Back to chat
          </Link>
          <Link className="ticket-back-link" href="/support/tickets">
            My support
          </Link>
        </div>
      </header>

      <section className="product-panel">
        <form className="product-search-form" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor="product-search">
            Search products
          </label>
          <input
            id="product-search"
            maxLength={100}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Try “blue hoodie” or “running shoes under $100”"
            required
            value={query}
          />
          <button
            className="ticket-primary-button"
            disabled={isSearching || !query.trim()}
            type="submit"
          >
            {isSearching ? "Searching..." : "Search"}
          </button>
        </form>

        {error && <p className="ticket-error" role="alert">{error}</p>}
        {!error && hasSearched && products.length === 0 && !isSearching && (
          <p className="product-empty">
            No published products matched that search. Try another name or category.
          </p>
        )}

        {products.length > 0 && (
          <ul className="product-grid">
            {products.map((product) => {
              const availableVariants = product.variants.nodes.filter(
                (variant) => variant.availableForSale,
              );
              const variantNames = availableVariants
                .map((variant) => variant.title)
                .filter((name) => name !== "Default Title")
                .slice(0, 5);

              return (
                <li className="product-card" key={product.onlineStoreUrl}>
                  <div className="product-card-heading">
                    <h2>{product.title}</h2>
                    <span
                      className={`product-availability${availableVariants.length ? " product-availability--available" : ""}`}
                    >
                      {availableVariants.length ? "Available" : "Currently unavailable"}
                    </span>
                  </div>
                  <p className="product-price">{formatPriceRange(product)}</p>
                  {variantNames.length > 0 && (
                    <p className="product-variants">
                      Available options: {variantNames.join(", ")}
                      {availableVariants.length > variantNames.length ? ", and more" : ""}
                    </p>
                  )}
                  <a
                    className="product-view-link"
                    href={product.onlineStoreUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    View in store
                  </a>
                </li>
              );
            })}
          </ul>
        )}
        {!hasSearched && (
          <p className="product-empty">
            Product availability can change; confirm details on the store page before ordering.
          </p>
        )}
      </section>
    </main>
  );
}
