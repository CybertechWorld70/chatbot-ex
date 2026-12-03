import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import ShopifyProductCatalog from "./shopify-product-catalog";

export default async function ProductsPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return <ShopifyProductCatalog />;
}
