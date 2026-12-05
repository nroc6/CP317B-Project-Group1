/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { requireSupabaseAdmin } from '../supabaseAdmin.ts';
import { type Actor, DomainError, cleanString, toDateOnly } from './types.ts';
import { NEW_ORDER_ITEM_COLUMNS, isMissingColumnError, withoutColumns } from './schema.ts';
import { pickupDays } from '../../src/lib/pickup.js';
import { MAX_PER_LINE, SOLD_BY, isValidQty, lineCents, qtyText, round3, selling } from '../../src/lib/selling.js';

export type OrderStatus = 'awaiting_pickup' | 'completed' | 'cancelled' | 'no_show';

export interface CheckoutItemInput {
  productId: string;
  quantity: number;
}

export interface CreateOrderInput {
  items: CheckoutItemInput[];
  pickupWindow: string;
  // Optional per-vendor pickup choice ({ vendorId: "St. Jacobs — Sat, Oct 10" }); falls back to pickupWindow.
  pickupWindows?: Record<string, string>;
  customerNote?: string;
}

interface OrderItemSnapshot {
  product_id: string;
  name_snapshot: string;
  price_cents_snapshot: number;
  unit_snapshot: string;
  quantity: number;
  sold_by_snapshot: string;
  line_cents_snapshot: number;
}

interface VendorOrderGroup {
  vendorId: string;
  marketId: string;
  vendorName: string;
  market: { name: string; hours_table: object[] };
  pickupWindow: string;
  totalCents: number;
  items: OrderItemSnapshot[];
}

const PAYMENT_METHOD = 'Pay in person at pickup (Cash, Debit, or e-Transfer)';

// Columns + joins needed to serialize a full order for the client.
const ORDER_SELECT = `
  *,
  vendors ( name, stall_location, pickup_instructions ),
  markets ( name, address, hours_table ),
  order_items ( * )
`;

// Order status machine: everything starts awaiting pickup, and all other states are terminal.
const LEGAL_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  awaiting_pickup: ['completed', 'cancelled', 'no_show'],
  completed: [],
  cancelled: [],
  no_show: [],
};

// Human-readable label shown next to each status in the UI.
function formatStatusLabel(status: string): string {
  switch (status) {
    case 'completed':
      return 'Completed (Paid in person)';
    case 'cancelled':
      return 'Cancelled';
    case 'no_show':
      return 'Missed Pickup';
    default:
      return 'Awaiting Pickup (Pay in Person)';
  }
}

// Converts an orders row (with joins from ORDER_SELECT) into the client shape.
export function serializeOrder(row: Record<string, unknown>) {
  const vendor = (row.vendors as Record<string, unknown> | null) || null;
  const market = (row.markets as Record<string, unknown> | null) || null;
  const rawItems = Array.isArray(row.order_items)
    ? (row.order_items as Array<Record<string, unknown>>)
    : [];

  return {
    id: row.id as string,
    date: toDateOnly(row.created_at),
    createdAt: row.created_at as string,
    customerId: (row.customer_id as string) || null,
    customerEmail: row.customer_email as string,
    customerName: row.customer_name as string,
    vendorId: row.vendor_id as string,
    vendorName: (vendor?.name as string) || (row.vendor_id as string),
    marketId: row.market_id as string,
    marketName: (market?.name as string) || (row.market_id as string),
    pickupWindow: row.pickup_window as string,
    stallLocation: (vendor?.stall_location as string) || '',
    pickupInstructions: (vendor?.pickup_instructions as string) || '',
    marketAddress: (market?.address as string) || '',
    marketHours: Array.isArray(market?.hours_table) ? market.hours_table : [],
    customerNote: (row.customer_note as string) || '',
    total: Number(row.total_cents) / 100,
    totalCents: Number(row.total_cents),
    status: row.status as OrderStatus,
    statusLabel: formatStatusLabel(row.status as string),
    paymentMethod: (row.payment_method as string) || PAYMENT_METHOD,
    items: rawItems.map((item) => ({
      id: (item.product_id as string) || (item.id as string),
      name: item.name_snapshot as string,
      quantity: Number(item.quantity),
      price: Number(item.price_cents_snapshot) / 100,
      unit: item.unit_snapshot as string,
      soldBy: (item.sold_by_snapshot as string) || SOLD_BY.EACH,
      // Older rows have no line total: price × quantity.
      lineTotal:
        item.line_cents_snapshot != null
          ? Number(item.line_cents_snapshot) / 100
          : (Number(item.price_cents_snapshot) * Number(item.quantity)) / 100,
    })),
    isEstimate: rawItems.some((item) => item.sold_by_snapshot && item.sold_by_snapshot !== SOLD_BY.EACH),
  };
}

// Validates basket entries and merges duplicate products into one quantity each.
// Per-product rules (whole items vs. weight steps) are checked once the products are loaded.
function normalizeBasket(items: CheckoutItemInput[]): Map<string, number> {
  const requested = new Map<string, number>();
  for (const entry of items) {
    if (!entry || typeof entry.productId !== 'string' || !entry.productId.trim()) {
      throw new DomainError('Invalid product identifier in basket.', 400);
    }
    const qty = Number(entry.quantity);
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_PER_LINE) {
      throw new DomainError(`Quantities must be above 0 and at most ${MAX_PER_LINE}.`, 400);
    }
    requested.set(entry.productId, round3((requested.get(entry.productId) || 0) + qty));
  }
  return requested;
}

// Products row (snake_case) → the camelCase shape selling.js expects.
function sellingShape(row: Record<string, unknown>) {
  return {
    unit: row.unit as string,
    priceCents: Number(row.price_cents),
    soldBy: (row.sold_by as string) || null,
    weightStep: row.weight_step,
    approxWeight: row.approx_weight,
    stockLeft: row.stock_left,
  };
}

// Adds delta to a product's stock_left (no-op when stock isn't tracked).
// Uses compare-and-set on the old value so two checkouts can't both take the last jar.
// Returns false when taking stock would go below zero.
// Options for giving stock back after a cancellation:
//  - capAtWeekly: never go above the usual amount (a restock since the order already refilled it)
//  - soldBy: skip when the product is now sold differently (e.g. pieces → lb), since the units no longer match
async function adjustStock(
  productId: string,
  delta: number,
  opts: { capAtWeekly?: boolean; soldBy?: string } = {}
): Promise<boolean> {
  const db = requireSupabaseAdmin();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row, error } = await db
      .from('products')
      .select('stock_left, weekly_stock, sold_by')
      .eq('id', productId)
      .maybeSingle();
    if (error && isMissingColumnError(error)) return true; // database not updated yet: no stock tracking
    if (error) throw new DomainError(error.message, 500);
    if (!row || row.stock_left == null) return true;
    if (opts.soldBy && (row.sold_by || SOLD_BY.EACH) !== opts.soldBy) return true;
    const current = Number(row.stock_left);
    let next = round3(current + delta);
    if (opts.capAtWeekly && row.weekly_stock != null) next = Math.min(next, Number(row.weekly_stock));
    if (delta > 0 && next <= current) return true; // already at (or above) the usual amount
    if (next < -1e-9) return false;
    const { data: updated, error: updErr } = await db
      .from('products')
      .update({ stock_left: Math.max(0, next) })
      .eq('id', productId)
      .eq('stock_left', row.stock_left as number)
      .select('id');
    if (updErr) throw new DomainError(updErr.message, 500);
    if (updated && updated.length > 0) return true;
    // Someone else changed it between the read and the write: try again.
  }
  throw new DomainError('This product is very busy right now. Please try again.', 409);
}

export const OrderModel = {
  // Lists orders the actor placed, plus (for vendors) orders placed at their stall.
  async listForActor(actor: Actor) {
    const db = requireSupabaseAdmin();

    let query = db.from('orders').select(ORDER_SELECT).order('created_at', { ascending: false });

    if (actor.role === 'vendor' && actor.vendorId) {
      query = query.or(`customer_id.eq.${actor.id},vendor_id.eq.${actor.vendorId}`);
    } else {
      query = query.eq('customer_id', actor.id);
    }

    const { data, error } = await query;
    if (error) {
      throw new DomainError(error.message, 500);
    }

    return (data || []).map((row) => serializeOrder(row as Record<string, unknown>));
  },

  // Checks out a cart: re-reads live prices and splits it into one order per vendor.
  async createBatch(input: CreateOrderInput, actor: Actor) {
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new DomainError('Your pre-order basket is empty.', 400);
    }

    const pickupWindow = cleanString(input.pickupWindow);
    const customerNote = cleanString(input.customerNote).slice(0, 500);
    const requested = normalizeBasket(input.items);

    const db = requireSupabaseAdmin();

    // Fetch authoritative prices, availability, stock and vendor/market links (never trust client prices).
    const { data: productRows, error: prodErr } = await db
      .from('products')
      .select('*, vendors ( id, name, market_id, is_approved, markets ( name, hours_table ) )')
      .in('id', Array.from(requested.keys()));

    if (prodErr) {
      throw new DomainError(prodErr.message, 500);
    }

    const productsById = new Map<string, Record<string, unknown>>();
    for (const row of productRows || []) {
      productsById.set(row.id as string, row as Record<string, unknown>);
    }

    // Validate each product and group the line items by vendor.
    const groups = new Map<string, VendorOrderGroup>();

    for (const [productId, quantity] of requested.entries()) {
      const prod = productsById.get(productId);
      if (!prod) {
        throw new DomainError(`A product in your basket is no longer available (${productId}).`, 400);
      }
      if (!prod.is_available) {
        throw new DomainError(`"${prod.name}" is currently sold out for this pickup.`, 409);
      }
      const vendor = prod.vendors as Record<string, unknown> | null;
      if (!vendor || !vendor.is_approved) {
        throw new DomainError(`Vendor for "${prod.name}" is not currently accepting orders.`, 400);
      }

      if (actor.vendorId && actor.vendorId === prod.vendor_id) {
        throw new DomainError(`"${prod.name}" is from your own stall, so it can't be pre-ordered from this account.`, 400);
      }

      const shape = sellingShape(prod);
      const rules = selling(shape);
      if (!isValidQty(shape, quantity)) {
        throw new DomainError(
          rules.soldBy === SOLD_BY.WEIGHT
            ? `"${prod.name}" is sold in steps of ${rules.step} ${rules.unit} (up to ${MAX_PER_LINE}).`
            : `"${prod.name}" must be ordered in whole numbers (up to ${MAX_PER_LINE}).`,
          400
        );
      }
      if (rules.stockLeft != null && quantity > rules.stockLeft + 1e-9) {
        throw new DomainError(
          rules.stockLeft <= 0
            ? `"${prod.name}" just sold out.`
            : `Only ${qtyText(shape, rules.stockLeft)} of "${prod.name}" left. Lower the amount in your cart.`,
          409
        );
      }

      const vendorId = prod.vendor_id as string;
      let group = groups.get(vendorId);
      if (!group) {
        group = {
          vendorId,
          marketId: vendor.market_id as string,
          vendorName: vendor.name as string,
          market: vendor.markets as VendorOrderGroup['market'],
          pickupWindow: '',
          totalCents: 0,
          items: [],
        };
        groups.set(vendorId, group);
      }

      const cents = lineCents(shape, quantity);
      group.totalCents += cents;
      group.items.push({
        product_id: productId,
        name_snapshot: prod.name as string,
        price_cents_snapshot: Number(prod.price_cents),
        unit_snapshot: rules.unit,
        quantity,
        sold_by_snapshot: rules.soldBy,
        line_cents_snapshot: cents,
      });
    }

    // Each order needs a real, upcoming market day, checked before any stock is taken.
    for (const group of groups.values()) {
      const chosen = cleanString(input.pickupWindows?.[group.vendorId]) || pickupWindow;
      const open = pickupDays(group.market?.hours_table, group.market?.name);
      if (!open.some((d: { label: string }) => d.label === chosen)) {
        throw new DomainError(`Choose an upcoming market day for ${group.vendorName}.`, 400);
      }
      group.pickupWindow = chosen;
    }

    const customerName = `${actor.firstName} ${actor.lastName}`.trim() || actor.email;
    const createdOrderIds: string[] = [];
    const takenStock: Array<[string, number]> = [];

    // All-or-nothing: if anything below fails, give the stock back and delete orders made so far,
    // so a retry can't leave a vendor with a duplicate order.
    const rollback = async () => {
      for (const [productId, qty] of takenStock) {
        await adjustStock(productId, qty).catch((err) =>
          console.error(`[checkout] rollback: couldn't return ${qty} of ${productId}:`, err)
        );
      }
      if (createdOrderIds.length > 0) {
        const { error: itemsDelErr } = await db.from('order_items').delete().in('order_id', createdOrderIds);
        const { error: ordersDelErr } = await db.from('orders').delete().in('id', createdOrderIds);
        if (itemsDelErr || ordersDelErr) {
          console.error('[checkout] rollback: couldn\'t delete partial orders', createdOrderIds, itemsDelErr || ordersDelErr);
        }
      }
    };

    try {
      // Reserve stock first.
      for (const [productId, quantity] of requested.entries()) {
        const ok = await adjustStock(productId, -quantity);
        if (!ok) {
          const name = productsById.get(productId)?.name;
          throw new DomainError(`Someone just bought the last of "${name}". Lower the amount and try again.`, 409);
        }
        takenStock.push([productId, quantity]);
      }

      // Insert one order row (plus its item snapshots) per vendor.
      for (const group of groups.values()) {
        const orderId = `ORD-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

        const { error: orderErr } = await db.from('orders').insert({
          id: orderId,
          customer_id: actor.id,
          customer_email: actor.email,
          customer_name: customerName,
          vendor_id: group.vendorId,
          market_id: group.marketId,
          pickup_window: group.pickupWindow,
          customer_note: customerNote,
          total_cents: group.totalCents,
          status: 'awaiting_pickup',
          payment_method: PAYMENT_METHOD,
        });

        if (orderErr) {
          throw new DomainError(orderErr.message, 500);
        }
        createdOrderIds.push(orderId);

        const itemsPayload = group.items.map((item) => ({ order_id: orderId, ...item }));
        let { error: itemsErr } = await db.from('order_items').insert(itemsPayload);
        if (itemsErr && isMissingColumnError(itemsErr)) {
          // Database not updated yet: save the items without the new snapshot columns.
          ({ error: itemsErr } = await db
            .from('order_items')
            .insert(itemsPayload.map((item) => withoutColumns(item as Record<string, unknown>, NEW_ORDER_ITEM_COLUMNS))));
        }
        if (itemsErr) {
          throw new DomainError(itemsErr.message, 500);
        }
      }
    } catch (err) {
      await rollback();
      throw err;
    }

    // Re-read the new orders with joins so the response matches listForActor.
    const { data: hydrated, error: hydrateErr } = await db
      .from('orders')
      .select(ORDER_SELECT)
      .in('id', createdOrderIds)
      .order('created_at', { ascending: false });

    // The orders are saved at this point. If reading them back fails, still report success
    // (with the IDs) so the shopper doesn't retry and order twice; the orders list loads them later.
    if (hydrateErr || !hydrated) {
      console.error('[checkout] orders saved but re-read failed:', createdOrderIds, hydrateErr);
      return createdOrderIds.map((id) => ({ id, items: [], status: 'awaiting_pickup' }));
    }

    return hydrated.map((row) => serializeOrder(row as Record<string, unknown>));
  },

  // Moves an order to a new status, enforcing the status machine and who may make each change.
  async transition(orderId: string, targetStatus: OrderStatus, actor: Actor) {
    const db = requireSupabaseAdmin();

    const { data: existing, error: fetchErr } = await db
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchErr) {
      throw new DomainError(fetchErr.message, 500);
    }
    if (!existing) {
      throw new DomainError('Order not found.', 404);
    }

    const currentStatus = existing.status as OrderStatus;
    const allowedNext = LEGAL_TRANSITIONS[currentStatus] || [];
    if (!allowedNext.includes(targetStatus)) {
      throw new DomainError(
        `Cannot transition order from "${currentStatus}" to "${targetStatus}".`,
        409
      );
    }

    // Vendors mark pickup outcomes; only the customer can cancel.
    if (targetStatus === 'completed' || targetStatus === 'no_show') {
      if (actor.role !== 'vendor' || actor.vendorId !== existing.vendor_id) {
        throw new DomainError('Only the fulfilling vendor can update pickup completion.', 403);
      }
    } else if (targetStatus === 'cancelled') {
      if (existing.customer_id !== actor.id) {
        throw new DomainError('Only the customer who placed this pre-order can cancel it.', 403);
      }
    }

    // Matching on the current status guards against a concurrent transition.
    const { data: updated, error: updErr } = await db
      .from('orders')
      .update({ status: targetStatus })
      .eq('id', orderId)
      .eq('status', currentStatus)
      .select(ORDER_SELECT)
      .single();

    if (updErr || !updated) {
      throw new DomainError(updErr?.message || 'Failed to update order status.', 500);
    }

    // A cancelled pre-order puts its items back on the shelf.
    if (targetStatus === 'cancelled') {
      const items = Array.isArray((updated as Record<string, unknown>).order_items)
        ? ((updated as Record<string, unknown>).order_items as Array<Record<string, unknown>>)
        : [];
      for (const item of items) {
        if (item.product_id) {
          await adjustStock(item.product_id as string, Number(item.quantity), {
            capAtWeekly: true,
            soldBy: (item.sold_by_snapshot as string) || undefined,
          }).catch((err) => console.error(`[orders] couldn't return stock for ${item.product_id} after cancelling ${orderId}:`, err));
        }
      }
    }

    return serializeOrder(updated as Record<string, unknown>);
  },
};
