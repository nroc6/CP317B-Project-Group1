/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { requireSupabaseAdmin } from '../supabaseAdmin.js';
import { type Actor, DomainError, cleanString, toDateOnly } from './types.js';
import { invalidateActorCache } from './User.js';

// Throws unless the actor is a staff (admin) account.
function assertAdmin(actor: Actor) {
  if (actor.role !== 'admin') {
    throw new DomainError('Only staff accounts can review vendors.', 403);
  }
}

function serializeVendor(row: Record<string, unknown>) {
  const market = (Array.isArray(row.markets) ? row.markets[0] : row.markets) as { name?: string } | null;
  return {
    id: row.id as string,
    name: row.name as string,
    category: (row.category as string) || '',
    shortDescription: (row.short_description as string) || '',
    marketId: row.market_id as string,
    marketName: market?.name || (row.market_id as string),
    isApproved: Boolean(row.is_approved),
    submittedAt: toDateOnly(row.created_at),
  };
}

export const AdminModel = {
  // Vendor stalls waiting for approval, oldest first.
  async listPendingVendors(actor: Actor) {
    assertAdmin(actor);
    const { data, error } = await requireSupabaseAdmin()
      .from('vendors')
      .select('id, name, category, short_description, market_id, is_approved, created_at, markets ( name )')
      .eq('is_approved', false)
      .order('created_at', { ascending: true });
    if (error) throw new DomainError(error.message, 500);
    return (data || []).map((row) => serializeVendor(row as Record<string, unknown>));
  },

  // Approves a stall (or puts it back in the queue when approved = false, for "Undo").
  async setApproval(vendorId: string, approved: boolean, actor: Actor) {
    assertAdmin(actor);
    const id = cleanString(vendorId);
    const { data, error } = await requireSupabaseAdmin()
      .from('vendors')
      .update({ is_approved: approved })
      .eq('id', id)
      .select('id, name, category, short_description, market_id, is_approved, created_at, markets ( name )')
      .maybeSingle();
    if (error) throw new DomainError(error.message, 500);
    if (!data) throw new DomainError('Vendor not found.', 404);
    invalidateActorCache(); // the stall owner's "approved" flag just changed
    return serializeVendor(data as Record<string, unknown>);
  },

  // Rejects a pending stall by removing it. Approved stalls can't be removed here.
  // Pending stalls can't have products or orders (unapproved vendors can't publish), so nothing else is lost.
  async rejectVendor(vendorId: string, actor: Actor) {
    assertAdmin(actor);
    const id = cleanString(vendorId);
    const db = requireSupabaseAdmin();
    const { data: existing, error: fetchErr } = await db.from('vendors').select('id, is_approved').eq('id', id).maybeSingle();
    if (fetchErr) throw new DomainError(fetchErr.message, 500);
    if (!existing) throw new DomainError('Vendor not found.', 404);
    if (existing.is_approved) throw new DomainError('Approved vendors cannot be rejected from the queue.', 409);
    const { error } = await db.from('vendors').delete().eq('id', id).eq('is_approved', false);
    if (error) throw new DomainError(error.message, 500);
    invalidateActorCache();
    return { rejected: true, id };
  },
};
