/**
 * The retailer's own public product data, read by the shopper itself.
 *
 * Shopify stores serve every product as JSON at /products/<handle>.js: each
 * variant's id, title, sku, price in minor units (pence/cents) and
 * `available`. Read 2026-12-01 on thepihut.com and shop.pimoroni.com (the
 * same feed bounties#239/#240 point to). No login, no cart, no cookies.
 */
export interface StoreVariant {
  id: string;
  title: string;
  sku: string | null;
  /** Major units (GBP 105.60), converted from the feed's minor units */
  price: number;
  available: boolean;
}

export interface StoreRead {
  ok: boolean;
  url: string;
  productTitle: string | null;
  variant: StoreVariant | null;
  readAt: string;
  latencyMs: number;
  error: string | null;
}

/** The variant from a Shopify product feed (the parsed /products/<handle>.js). Pure. */
export function variantFromFeed(feed: unknown, variantId: string): { productTitle: string | null; variant: StoreVariant | null } {
  const f = feed as { title?: unknown; variants?: unknown } | null;
  const title = typeof f?.title === 'string' ? f.title : null;
  if (!Array.isArray(f?.variants)) return { productTitle: title, variant: null };
  for (const raw of f!.variants as Array<Record<string, unknown>>) {
    if (String(raw.id) !== variantId) continue;
    const minor = Number(raw.price);
    if (!Number.isInteger(minor) || minor < 0) return { productTitle: title, variant: null };
    return {
      productTitle: title,
      variant: {
        id: String(raw.id),
        title: String(raw.title ?? ''),
        sku: typeof raw.sku === 'string' && raw.sku ? raw.sku : null,
        price: minor / 100,
        available: raw.available === true,
      },
    };
  }
  return { productTitle: title, variant: null };
}

/** Read one variant from the store's public feed. Never throws. */
export async function readStore(store: string, handle: string, variantId: string, fetchFn: typeof fetch = fetch): Promise<StoreRead> {
  const url = `https://${store}/products/${handle}.js`;
  const started = Date.now();
  const readAt = new Date().toISOString();
  try {
    const res = await fetchFn(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { ok: false, url, productTitle: null, variant: null, readAt, latencyMs: Date.now() - started, error: `http ${res.status}` };
    const { productTitle, variant } = variantFromFeed(await res.json(), variantId);
    if (!variant) return { ok: false, url, productTitle, variant: null, readAt, latencyMs: Date.now() - started, error: `variant ${variantId} is not in the feed` };
    return { ok: true, url, productTitle, variant, readAt, latencyMs: Date.now() - started, error: null };
  } catch (err) {
    return { ok: false, url, productTitle: null, variant: null, readAt, latencyMs: Date.now() - started, error: err instanceof Error ? err.message : String(err) };
  }
}
