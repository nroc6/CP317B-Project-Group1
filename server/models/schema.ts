/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { requireSupabaseAdmin } from '../supabaseAdmin.js';

// Columns added by docs/migrations/2026-11-30_product_selling_stock_photos.sql.
// Until that migration runs on a database, the server works without them: products save the
// old way (no stock limits, weights or photos) instead of failing.
export const NEW_PRODUCT_COLUMNS = ['sold_by', 'weight_step', 'approx_weight', 'weekly_stock', 'stock_left', 'image_url'];
export const NEW_ORDER_ITEM_COLUMNS = ['sold_by_snapshot', 'line_cents_snapshot'];

// New category names, mapped to the old ones for databases that still only allow the old list.
export const OLD_CATEGORY_FOR: Record<string, string> = {
  'Dairy & Eggs': 'Dairy & Cheese',
  'Meat & Fish': 'Meats & Dairy',
};

// True for "this column doesn't exist" errors from PostgREST (PGRST204) or Postgres (42703).
export function isMissingColumnError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === 'PGRST204' || e.code === '42703') return true;
  return /could not find the '.*' column|column .* does not exist/i.test(e.message || '');
}

// True for a CHECK-constraint failure (e.g. an old rule limiting product categories).
export function isCheckViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === '23514';
}

export function withoutColumns<T extends Record<string, unknown>>(row: T, columns: string[]): T {
  const copy = { ...row };
  for (const c of columns) delete copy[c];
  return copy;
}

// Whether the migration has run (checked once a minute).
let cached: { value: boolean; at: number } | null = null;
export async function hasSellingColumns(): Promise<boolean> {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const { error } = await requireSupabaseAdmin().from('products').select(NEW_PRODUCT_COLUMNS.join(', ')).limit(1);
  const value = !(error && isMissingColumnError(error));
  cached = { value, at: Date.now() };
  return value;
}
