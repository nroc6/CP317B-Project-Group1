/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { requireSupabaseAdmin } from '../supabaseAdmin.js';
import { type Actor, DomainError, cleanString } from './types.js';
import { NEW_PRODUCT_COLUMNS, OLD_CATEGORY_FOR, hasSellingColumns, isCheckViolation, isMissingColumnError, withoutColumns } from './schema.js';

import {
  CATEGORIES,
  LEGACY_CATEGORIES,
  EACH_UNITS,
  WEIGHT_UNITS,
  WEIGHT_STEPS,
  SOLD_BY,
  SOLD_BY_VALUES,
} from '../../src/lib/selling.js';

// Must stay in sync with the image keys in src/data.js (ASSET_IMAGES).
const ALLOWED_IMAGE_KEYS = new Set(['produce', 'bakery', 'preserves', 'hero']);
// New categories, plus the old names so untouched rows stay valid.
const ALLOWED_CATEGORIES = new Set([...CATEGORIES, ...Object.keys(LEGACY_CATEGORIES)]);
const IMAGE_KEY_FOR: Record<string, string> = { Produce: 'produce', Bakery: 'bakery', 'Honey & Preserves': 'preserves' };

export const PRODUCT_IMAGE_BUCKET = 'product-images';

export interface ProductInput {
  name: string;
  price: number;
  unit: string;
  category: string;
  description?: string;
  isAvailable?: boolean;
  imageKey?: string;
  soldBy?: string;
  weightStep?: number | null;
  approxWeight?: number | null;
  weeklyStock?: number | null;
  stockLeft?: number | null;
  // The "left right now" value the edit form started from. When sent, stockLeft is only saved
  // if stock hasn't changed since (a shopper may have pre-ordered while the form was open).
  stockLeftWas?: number | null;
  imageUrl?: null; // only null (remove photo) is accepted; photos are set by the upload route
}

const numOrNull = (v: unknown) => (v == null || v === '' ? null : Number(v));

// Converts a products DB row (integer cents) into the client shape (dollar price).
export function serializeProduct(row: Record<string, unknown>) {
  return {
    id: row.id as string,
    vendorId: row.vendor_id as string,
    name: row.name as string,
    price: Number(row.price_cents) / 100,
    priceCents: Number(row.price_cents),
    unit: row.unit as string,
    category: row.category as string,
    description: (row.description as string) || '',
    isAvailable: Boolean(row.is_available),
    imageKey: (row.image_key as string) || 'produce',
    imageUrl: (row.image_url as string) || null,
    soldBy: (row.sold_by as string) || null,
    weightStep: numOrNull(row.weight_step),
    approxWeight: numOrNull(row.approx_weight),
    weeklyStock: numOrNull(row.weekly_stock),
    stockLeft: numOrNull(row.stock_left),
    createdAt: row.created_at as string,
  };
}

// Throws unless the actor is an approved vendor; returns their vendor ID.
function assertApprovedVendor(actor: Actor): string {
  if (actor.role !== 'vendor' || !actor.vendorId) {
    throw new DomainError('Only vendor accounts can manage stall inventory.', 403);
  }
  if (!actor.isApproved) {
    throw new DomainError(
      'Your vendor stall is pending admin approval before publishing products.',
      403
    );
  }
  return actor.vendorId;
}

// Validates client input into DB columns; on update, only fields that were sent are included.
function validateProductFields(input: Partial<ProductInput>, isCreate: boolean, existing?: Record<string, unknown>) {
  const clean: Record<string, unknown> = {};
  const has = (field: keyof ProductInput) => isCreate || input[field] !== undefined;

  if (has('name')) {
    const name = cleanString(input.name);
    if (!name || name.length > 120) {
      throw new DomainError('Product name is required (max 120 characters).', 400);
    }
    clean.name = name;
  }

  if (has('price')) {
    const price = Number(input.price);
    if (!Number.isFinite(price) || price <= 0 || price > 10000) {
      throw new DomainError('Product price must be a positive number.', 400);
    }
    clean.price_cents = Math.round(price * 100);
  }

  // Unknown categories / image keys fall back to safe defaults instead of erroring.
  if (has('category')) {
    const category = cleanString(input.category, 'Produce');
    clean.category = ALLOWED_CATEGORIES.has(category) ? category : 'Produce';
  }

  if (has('description')) {
    const description = cleanString(input.description);
    if (description.length > 1000) {
      throw new DomainError('Description must be under 1000 characters.', 400);
    }
    clean.description = description;
  }

  if (has('isAvailable')) {
    clean.is_available = input.isAvailable === true || (input.isAvailable as unknown) === 'true';
  }

  if (has('imageKey')) {
    const key = cleanString(input.imageKey, 'produce');
    clean.image_key = ALLOWED_IMAGE_KEYS.has(key) ? key : 'produce';
  } else if (clean.category) {
    clean.image_key = IMAGE_KEY_FOR[clean.category as string] || 'produce';
  }

  // How it's sold: sent together (sold by + unit + its step / piece weight) whenever any of them changes.
  if (isCreate || input.soldBy !== undefined || input.unit !== undefined) {
    // A change to just one of the two keeps the stored value for the other.
    const soldBy = cleanString(input.soldBy, (existing?.sold_by as string) || SOLD_BY.EACH);
    if (!SOLD_BY_VALUES.includes(soldBy)) {
      throw new DomainError('Choose how this product is sold: each, by weight, or by weight in pieces.', 400);
    }
    const unit = cleanString(input.unit, (existing?.unit as string) || '').toLowerCase();
    clean.sold_by = soldBy;
    if (soldBy === SOLD_BY.EACH) {
      if (!EACH_UNITS.includes(unit)) {
        throw new DomainError(`Unit must be one of: ${EACH_UNITS.join(', ')}.`, 400);
      }
      clean.unit = unit;
      clean.weight_step = null;
      clean.approx_weight = null;
    } else {
      if (!WEIGHT_UNITS.includes(unit)) {
        throw new DomainError('Weighed products are priced per lb or per kg.', 400);
      }
      clean.unit = unit;
      if (soldBy === SOLD_BY.WEIGHT) {
        const step = Number(input.weightStep);
        if (!WEIGHT_STEPS[unit as 'lb' | 'kg'].includes(step)) {
          throw new DomainError(`Order step must be one of ${WEIGHT_STEPS[unit as 'lb' | 'kg'].join(', ')} ${unit}.`, 400);
        }
        clean.weight_step = step;
        clean.approx_weight = null;
      } else {
        const approx = Number(input.approxWeight);
        if (!Number.isFinite(approx) || approx <= 0 || approx > 50) {
          throw new DomainError(`Enter about how much one piece weighs (in ${unit}).`, 400);
        }
        clean.approx_weight = Math.round(approx * 1000) / 1000;
        clean.weight_step = null;
      }
    }
  }

  // Stock is counted in the same units customers order in (items, pieces, or lb/kg). Blank = no limit.
  const soldByForStock = (clean.sold_by as string) || (existing?.sold_by as string) || SOLD_BY.EACH;
  const checkStock = (value: unknown, label: string) => {
    if (value === null || value === '' || value === undefined) return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 100000) {
      throw new DomainError(`${label} must be a number from 0 up, or blank for no limit.`, 400);
    }
    if (soldByForStock !== SOLD_BY.WEIGHT && !Number.isInteger(n)) {
      throw new DomainError(`${label} must be a whole number.`, 400);
    }
    return Math.round(n * 1000) / 1000;
  };
  if (input.weeklyStock !== undefined || isCreate) {
    clean.weekly_stock = checkStock(input.weeklyStock, 'Amount per market day');
  }
  if (input.stockLeft !== undefined) {
    clean.stock_left = checkStock(input.stockLeft, 'Amount left');
  } else if (isCreate) {
    clean.stock_left = clean.weekly_stock ?? null;
  }

  if (input.imageUrl === null) {
    clean.image_url = null;
  }

  return clean;
}

// Loads a product and throws 404/403 unless it belongs to the given vendor.
async function fetchOwnedProduct(productId: string, vendorId: string) {
  const db = requireSupabaseAdmin();
  const { data: existing, error } = await db
    .from('products')
    .select('*')
    .eq('id', productId)
    .maybeSingle();

  if (error) {
    throw new DomainError(error.message, 500);
  }
  if (!existing) {
    throw new DomainError('Product not found.', 404);
  }
  if (existing.vendor_id !== vendorId) {
    throw new DomainError('You do not own this product.', 403);
  }
  return existing as Record<string, unknown>;
}

// Creates the public photo bucket the first time a photo is uploaded on this server.
let bucketReady = false;
async function ensureImageBucket() {
  if (bucketReady) return;
  await requireSupabaseAdmin()
    .storage.createBucket(PRODUCT_IMAGE_BUCKET, { public: true, fileSizeLimit: 2 * 1024 * 1024, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] })
    .catch(() => undefined); // "already exists" is fine
  bucketReady = true;
}

// Deletes a replaced/removed product photo from storage (best effort: a leftover file is harmless).
async function removeStoredImage(url: string | null | undefined) {
  const marker = `/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`;
  if (!url || !url.includes(marker)) return;
  const path = decodeURIComponent(url.slice(url.indexOf(marker) + marker.length));
  await requireSupabaseAdmin().storage.from(PRODUCT_IMAGE_BUCKET).remove([path]).catch(() => undefined);
}

export const ProductModel = {
  // Adds a new product to the actor's stall.
  async create(input: ProductInput, actor: Actor) {
    const vendorId = assertApprovedVendor(actor);
    const fields = validateProductFields(input, true);
    const db = requireSupabaseAdmin();

    let row: Record<string, unknown> = { id: `p-${crypto.randomUUID()}`, vendor_id: vendorId, ...fields };
    const insert = () => db.from('products').insert(row).select('*').single();
    let { data, error } = await insert();

    // Database not updated yet: save without the new columns (no stock/weights/photo).
    if (error && isMissingColumnError(error)) {
      row = withoutColumns(row, NEW_PRODUCT_COLUMNS);
      ({ data, error } = await insert());
    }
    // An old rule that only allows the old category names.
    if (error && isCheckViolation(error) && OLD_CATEGORY_FOR[row.category as string]) {
      row = { ...row, category: OLD_CATEGORY_FOR[row.category as string] };
      ({ data, error } = await insert());
    }

    if (error || !data) {
      throw new DomainError(error?.message || 'Failed to create product.', 500);
    }
    return serializeProduct(data);
  },

  // Applies a partial update to a product the actor owns.
  async update(productId: string, input: Partial<ProductInput>, actor: Actor) {
    const vendorId = assertApprovedVendor(actor);
    const existing = await fetchOwnedProduct(productId, vendorId);

    const updates = validateProductFields(input, false, existing);
    if (Object.keys(updates).length === 0) {
      return serializeProduct(existing);
    }

    // Switching how it's sold (e.g. each → by weight) can't keep a stock count in the old units.
    if (updates.sold_by && updates.sold_by !== (existing.sold_by || SOLD_BY.EACH) && updates.stock_left === undefined && existing.stock_left != null) {
      throw new DomainError('You changed how this is sold, so re-enter how much is left (in the new units).', 400);
    }

    const run = (fields: Record<string, unknown>, checkStock: boolean) => {
      let query = requireSupabaseAdmin().from('products').update(fields).eq('id', productId).eq('vendor_id', vendorId);
      if (checkStock && 'stock_left' in fields && input.stockLeftWas !== undefined) {
        query = input.stockLeftWas === null ? query.is('stock_left', null) : query.eq('stock_left', Number(input.stockLeftWas));
      }
      return query.select('*');
    };
    let { data, error } = await run(updates, true);

    // Database not updated yet: save the fields it has; the new ones (stock, weights, photo) are skipped.
    if (error && isMissingColumnError(error)) {
      const basic = withoutColumns(updates, NEW_PRODUCT_COLUMNS);
      if (Object.keys(basic).length === 0) {
        throw new DomainError('Stock, selling by weight and photos turn on after the database update. Ask your team to run the migration.', 409);
      }
      ({ data, error } = await run(basic, false));
    }
    if (error && isCheckViolation(error) && OLD_CATEGORY_FOR[updates.category as string]) {
      ({ data, error } = await run({ ...updates, category: OLD_CATEGORY_FOR[updates.category as string] }, true));
    }

    if (error) {
      throw new DomainError(error.message, 500);
    }
    if (!data || data.length === 0) {
      throw new DomainError('Someone pre-ordered this while you were editing, so the amount left changed. Close the form and open it again to see the new number.', 409);
    }
    if (updates.image_url === null && existing.image_url) {
      await removeStoredImage(existing.image_url as string);
    }
    return serializeProduct(data[0]);
  },

  // Lists every product on the actor's stall (newest first).
  async listMine(actor: Actor) {
    const vendorId = assertApprovedVendor(actor);
    const { data, error } = await requireSupabaseAdmin()
      .from('products')
      .select('*')
      .eq('vendor_id', vendorId)
      .order('created_at', { ascending: false });
    if (error) {
      throw new DomainError(error.message, 500);
    }
    return (data || []).map((row) => serializeProduct(row as Record<string, unknown>));
  },

  // New market day: refill each product with a usual amount back to that amount.
  // Products the vendor switched off stay off.
  async restock(actor: Actor) {
    const vendorId = assertApprovedVendor(actor);
    if (!(await hasSellingColumns())) {
      throw new DomainError('Stock tracking turns on after the database update. Ask your team to run the migration.', 409);
    }
    const db = requireSupabaseAdmin();
    const { data: rows, error } = await db
      .from('products')
      .select('id, weekly_stock')
      .eq('vendor_id', vendorId)
      .not('weekly_stock', 'is', null);
    if (error) {
      throw new DomainError(error.message, 500);
    }
    for (const row of rows || []) {
      const weekly = row.weekly_stock == null ? null : Number(row.weekly_stock);
      const { error: updErr } = await db
        .from('products')
        .update({ stock_left: weekly })
        .eq('id', row.id as string)
        .eq('vendor_id', vendorId);
      if (updErr) {
        throw new DomainError(updErr.message, 500);
      }
    }
    return ProductModel.listMine(actor);
  },

  // Saves a product photo (a resized JPEG/PNG/WebP data URL from the browser) to Supabase Storage.
  async setImage(productId: string, dataUrl: unknown, actor: Actor) {
    const vendorId = assertApprovedVendor(actor);
    if (!(await hasSellingColumns())) {
      throw new DomainError('Product photos turn on after the database update. Ask your team to run the migration.', 409);
    }
    const match = typeof dataUrl === 'string' ? dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!match) {
      throw new DomainError('Upload a JPEG, PNG or WebP photo.', 400);
    }
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length > 2 * 1024 * 1024) {
      throw new DomainError('That photo is too large (2 MB max after resizing).', 400);
    }
    // Check the file really is the image type it claims (first bytes of JPEG / PNG / WebP files).
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isWebp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
    if (!({ jpeg: isJpeg, png: isPng, webp: isWebp } as Record<string, boolean>)[match[1]]) {
      throw new DomainError("That file isn't a valid photo.", 400);
    }

    const db = requireSupabaseAdmin();
    await ensureImageBucket();
    const previous = await fetchOwnedProduct(productId, vendorId);

    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const path = `${vendorId}/${productId}-${Date.now()}.${ext}`;
    const { error: upErr } = await db.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .upload(path, bytes, { contentType: `image/${match[1]}`, upsert: true });
    if (upErr) {
      throw new DomainError(`Photo upload failed: ${upErr.message}`, 500);
    }
    const { data: pub } = db.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path);

    const { data, error } = await db
      .from('products')
      .update({ image_url: pub.publicUrl })
      .eq('id', productId)
      .eq('vendor_id', vendorId)
      .select('*')
      .single();
    if (error || !data) {
      throw new DomainError(error?.message || 'Failed to save the photo.', 500);
    }
    await removeStoredImage(previous.image_url as string | null);
    return serializeProduct(data);
  },

  // Deletes a product the actor owns.
  async remove(productId: string, actor: Actor) {
    const vendorId = assertApprovedVendor(actor);
    await fetchOwnedProduct(productId, vendorId);

    const { error } = await requireSupabaseAdmin()
      .from('products')
      .delete()
      .eq('id', productId)
      .eq('vendor_id', vendorId);

    if (error) {
      throw new DomainError(error.message, 500);
    }
    return { deleted: true, id: productId };
  },
};
