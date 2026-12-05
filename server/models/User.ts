/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { requireSupabaseAdmin } from '../supabaseAdmin.js';
import { type Actor, DomainError, cleanString, toDateOnly } from './types.js';

type VendorFields = Pick<Actor, 'vendorId' | 'vendorName' | 'marketId' | 'marketName' | 'isApproved'>;

// Supabase may return a joined row as an object or a one-element array.
function firstJoined<T>(value: unknown): T | null {
  return ((Array.isArray(value) ? value[0] : value) as T | undefined) ?? null;
}

// Signed-in users looked up in the last minute (profile + vendor link), keyed by user ID.
// Saves two database round trips on almost every API call. Cleared for a user when their
// profile changes, and for everyone when staff approve or reject a stall.
const ACTOR_TTL_MS = 60_000;
const ACTOR_CACHE_MAX = 1000;
const actorCache = new Map<string, { actor: Actor; at: number }>();

export function invalidateActorCache(userId?: string) {
  if (userId) actorCache.delete(userId);
  else actorCache.clear();
}

interface TokenUser {
  id: string;
  checkedWithSupabase?: boolean; // false when only the token's signature was checked locally
  email?: string;
  user_metadata?: Record<string, unknown>;
  created_at?: string;
}

// Checks the access token. With Supabase's asymmetric signing keys this happens locally
// (public key fetched once and cached), so there's no network call. Older projects that sign
// with a shared secret, and non-JWT tokens like the local mock's, fall back to asking Supabase.
async function verifyToken(accessToken: string): Promise<TokenUser> {
  const db = requireSupabaseAdmin();
  try {
    const { data, error } = await db.auth.getClaims(accessToken);
    const claims = data?.claims as Record<string, unknown> | undefined;
    // Only signed-in user tokens (not anon/service keys or other audiences).
    if (!error && claims?.sub && claims.aud === 'authenticated' && claims.role === 'authenticated') {
      return {
        checkedWithSupabase: false,
        id: claims.sub as string,
        email: claims.email as string | undefined,
        user_metadata: (claims.user_metadata as Record<string, unknown>) || {},
      };
    }
  } catch {
    // Not a JWT we can check locally: fall through to Supabase.
  }
  const {
    data: { user },
    error: authErr,
  } = await db.auth.getUser(accessToken);
  if (authErr || !user) {
    throw new DomainError('Unauthorized: invalid or expired session.', 401);
  }
  return { ...user, checkedWithSupabase: true };
}

// Asks Supabase directly whether the account behind a token still exists.
async function confirmUserExists(accessToken: string): Promise<TokenUser> {
  const {
    data: { user },
    error,
  } = await requireSupabaseAdmin().auth.getUser(accessToken);
  if (error || !user) {
    throw new DomainError('Unauthorized: this account no longer exists.', 401);
  }
  return { ...user, checkedWithSupabase: true };
}

export const UserModel = {
  // Verifies a Supabase access token and builds the Actor (profile + vendor link) for it.
  async resolveActorFromToken(accessToken: string): Promise<Actor> {
    const user = await verifyToken(accessToken);

    const cached = actorCache.get(user.id);
    if (cached && Date.now() - cached.at < ACTOR_TTL_MS) {
      return cached.actor;
    }
    const actor = await UserModel.loadActor(user, accessToken);
    if (actorCache.size >= ACTOR_CACHE_MAX) {
      actorCache.delete(actorCache.keys().next().value as string);
    }
    actorCache.set(user.id, { actor, at: Date.now() });
    return actor;
  },

  // Builds the Actor for a verified user from their profile and vendor rows.
  async loadActor(tokenUser: TokenUser, accessToken: string): Promise<Actor> {
    let user = tokenUser;
    const db = requireSupabaseAdmin();

    const { data: profile, error: profErr } = await db
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profErr) {
      throw new DomainError(profErr.message, 500);
    }

    // No profile and the token was only checked locally: make sure the account wasn't deleted
    // before re-creating its profile below (a deleted user's token stays signed for up to an hour).
    if (!profile && !user.checkedWithSupabase) {
      user = await confirmUserExists(accessToken);
    }

    const meta = user.user_metadata || {};
    // Admin (staff) can only come from the profiles row, never from self-set signup metadata.
    const role: Actor['role'] =
      profile?.role === 'admin'
        ? 'admin'
        : profile?.role === 'vendor' || meta.role === 'vendor'
          ? 'vendor'
          : 'customer';
    const firstName = (profile?.first_name as string) || (meta.first_name as string) || 'Market';
    const lastName = (profile?.last_name as string) || (meta.last_name as string) || 'Member';

    // Self-heal: create the profile if the signup trigger hasn't run yet.
    if (!profile) {
      await db.from('profiles').upsert({
        id: user.id,
        email: user.email || '',
        first_name: firstName,
        last_name: lastName,
        role,
      });
    }

    // Vendors carry their stall/market link; a vendor without a stall is treated as unapproved.
    let vendorFields: VendorFields = {
      vendorId: null,
      vendorName: null,
      marketId: null,
      marketName: null,
      isApproved: role !== 'vendor',
    };

    if (role === 'vendor') {
      const { data: vendor } = await db
        .from('vendors')
        .select('id, name, market_id, is_approved, markets ( name )')
        .eq('owner_user_id', user.id)
        .maybeSingle();

      if (vendor) {
        vendorFields = {
          vendorId: vendor.id as string,
          vendorName: vendor.name as string,
          marketId: vendor.market_id as string,
          marketName: firstJoined<{ name?: string }>(vendor.markets)?.name || null,
          isApproved: Boolean(vendor.is_approved),
        };
      }
    }

    return {
      id: user.id,
      email: user.email || (profile?.email as string) || '',
      firstName,
      lastName,
      role,
      city: (profile?.city as string) || null,
      ...vendorFields,
      createdAt: toDateOnly(profile?.created_at || user.created_at),
    };
  },

  // Updates the actor's own display name.
  async updateProfile(input: { firstName?: unknown; lastName?: unknown }, actor: Actor) {
    const firstName = cleanString(input.firstName);
    const lastName = cleanString(input.lastName);
    if (!firstName || firstName.length > 60 || lastName.length > 60) {
      throw new DomainError('Please enter a first name (max 60 characters).', 400);
    }
    const db = requireSupabaseAdmin();
    const { error } = await db
      .from('profiles')
      .update({ first_name: firstName, last_name: lastName })
      .eq('id', actor.id);
    if (error) {
      throw new DomainError(error.message, 500);
    }
    invalidateActorCache(actor.id);
    return { ...actor, firstName, lastName };
  },

  // Permanently deletes the actor's auth user (dependent rows cascade in the DB).
  async deleteAccount(actor: Actor) {
    const db = requireSupabaseAdmin();
    const { error } = await db.auth.admin.deleteUser(actor.id);
    if (error) {
      throw new DomainError(error.message, 500);
    }
    invalidateActorCache(actor.id);
    return { deleted: true };
  },
};
