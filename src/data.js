/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Public catalog reads (markets, approved vendors, products, reviews) straight from Supabase; protected by RLS.

import heroImg from './assets/images/hero_farmers_market_1793389204533.jpg';
import produceImg from './assets/images/market_fresh_produce_1793389203550.jpg';
import breadImg from './assets/images/artisan_sourdough_bread_1793389204722.jpg';
import honeyImg from './assets/images/maple_honey_preserves_1793389204233.jpg';
import { supabase, isSupabaseConfigured } from './lib/supabase.js';

// Image keys stored in the DB, mapped to bundled assets (keep in sync with ALLOWED_IMAGE_KEYS on the server).
export const ASSET_IMAGES = {
  hero: heroImg,
  produce: produceImg,
  bakery: breadImg,
  preserves: honeyImg,
};

// Rating shown for vendors that have no reviews yet.
const DEFAULT_RATING = { rating: 5.0, reviewCount: 0 };

// Turns an image key (or https URL) into a usable src, defaulting to the produce photo.
export function resolveAssetImage(imageKeyOrUrl) {
  if (!imageKeyOrUrl) return produceImg;
  if (ASSET_IMAGES[imageKeyOrUrl]) return ASSET_IMAGES[imageKeyOrUrl];
  if (typeof imageKeyOrUrl === 'string' && imageKeyOrUrl.startsWith('https://')) {
    return imageKeyOrUrl;
  }
  return produceImg;
}

// Converts a markets row into the client shape.
function mapMarketRow(row, vendorCount = 0) {
  const rawAnnouncement = row.announcement || null;
  const announcement = rawAnnouncement
    ? {
        ...rawAnnouncement,
        image: resolveAssetImage(rawAnnouncement.imageKey || rawAnnouncement.image),
      }
    : null;

  return {
    id: row.id,
    name: row.name,
    city: row.city,
    region: row.region,
    address: row.address,
    lat: Number(row.lat),
    lng: Number(row.lng),
    season: row.season,
    hoursTable: Array.isArray(row.hours_table) ? row.hours_table : [],
    summaryHours: row.summary_hours,
    description: row.description,
    announcement,
    vendorCount,
    heroImage: resolveAssetImage(row.hero_image_key),
  };
}

// Converts a vendors row (optionally joined with markets) into the client shape.
function mapVendorRow(row, ratingStats = DEFAULT_RATING) {
  const market = row.markets || null;
  return {
    id: row.id,
    ownerUserId: row.owner_user_id || null,
    name: row.name,
    marketId: row.market_id,
    marketName: market?.name || row.market_id,
    city: row.city,
    category: row.category,
    shortDescription: row.short_description,
    fullDescription: row.full_description,
    stallLocation: row.stall_location,
    pickupInstructions: row.pickup_instructions,
    image: resolveAssetImage(row.image_key),
    bannerImage: resolveAssetImage(row.banner_image_key || row.image_key),
    isApproved: Boolean(row.is_approved),
    rating: ratingStats.rating,
    reviewCount: ratingStats.reviewCount,
  };
}

// Converts a products row (integer cents) into the client shape (dollar price + image src).
function mapProductRow(row) {
  return {
    id: row.id,
    vendorId: row.vendor_id,
    name: row.name,
    price: Number(row.price_cents) / 100,
    priceCents: Number(row.price_cents),
    unit: row.unit,
    category: row.category,
    description: row.description || '',
    isAvailable: row.is_available !== false,
    imageKey: row.image_key || 'produce',
    image: row.image_url || resolveAssetImage(row.image_key),
    imageUrl: row.image_url || null,
    soldBy: row.sold_by || null,
    weightStep: row.weight_step == null ? null : Number(row.weight_step),
    approxWeight: row.approx_weight == null ? null : Number(row.approx_weight),
    weeklyStock: row.weekly_stock == null ? null : Number(row.weekly_stock),
    stockLeft: row.stock_left == null ? null : Number(row.stock_left),
  };
}

// Converts a reviews row into the client shape.
function mapReviewRow(row) {
  return {
    id: row.id,
    vendorId: row.vendor_id,
    orderId: row.order_id || null,
    customerId: row.customer_id || null,
    customerName: row.customer_name,
    verifiedOrder: true,
    date: row.created_at ? String(row.created_at).split('T')[0] : 'Recent',
    rating: Number(row.rating),
    comment: row.comment,
  };
}

// Returns the Supabase client, or throws a friendly error when env vars are missing.
function ensureClient() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment.'
    );
  }
  return supabase;
}

// Throws the Supabase error (if any) so callers can just await the query.
function throwIfError(error) {
  if (error) throw new Error(error.message);
}

// Averages a list of numeric ratings into { rating (1 decimal), reviewCount }.
function summarizeRatings(ratings) {
  if (ratings.length === 0) return DEFAULT_RATING;
  const average = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
  return { rating: Number(average.toFixed(1)), reviewCount: ratings.length };
}

// Builds a vendorId → rating summary map, optionally limited to some vendors.
async function computeVendorRatingMap(client, vendorIds = null) {
  let query = client.from('reviews').select('vendor_id, rating');
  if (Array.isArray(vendorIds) && vendorIds.length > 0) {
    query = query.in('vendor_id', vendorIds);
  }
  const { data } = await query;

  const ratingsByVendor = new Map();
  for (const row of data || []) {
    const list = ratingsByVendor.get(row.vendor_id) || [];
    list.push(Number(row.rating));
    ratingsByVendor.set(row.vendor_id, list);
  }

  const result = new Map();
  for (const [vendorId, ratings] of ratingsByVendor.entries()) {
    result.set(vendorId, summarizeRatings(ratings));
  }
  return result;
}

// Lists all markets with a count of their approved vendors.
export async function fetchMarkets() {
  const client = ensureClient();
  const [{ data: markets, error: mErr }, { data: vendors, error: vErr }] = await Promise.all([
    client.from('markets').select('*').order('name', { ascending: true }),
    client.from('vendors').select('id, market_id').eq('is_approved', true),
  ]);
  throwIfError(mErr);
  throwIfError(vErr);

  const countByMarket = new Map();
  for (const v of vendors || []) {
    countByMarket.set(v.market_id, (countByMarket.get(v.market_id) || 0) + 1);
  }

  return (markets || []).map((row) => mapMarketRow(row, countByMarket.get(row.id) || 0));
}

// Loads one market and its approved vendors (with ratings); null if not found.
export async function fetchMarketById(marketId) {
  const client = ensureClient();
  const { data: market, error: mErr } = await client
    .from('markets')
    .select('*')
    .eq('id', marketId)
    .maybeSingle();
  throwIfError(mErr);
  if (!market) return null;

  const { data: vendors, error: vErr } = await client
    .from('vendors')
    .select('*, markets ( name )')
    .eq('market_id', marketId)
    .eq('is_approved', true)
    .order('name', { ascending: true });
  throwIfError(vErr);

  const vendorRows = vendors || [];
  const vendorIds = vendorRows.map((v) => v.id);
  const [ratingMap, { data: productRows }] = await Promise.all([
    computeVendorRatingMap(client, vendorIds),
    vendorIds.length
      ? client.from('products').select('vendor_id, name, category, is_available').in('vendor_id', vendorIds)
      : Promise.resolve({ data: [] }),
  ]);

  // Product names per vendor, so the market page can search inside the market.
  const productsByVendor = new Map();
  for (const row of productRows || []) {
    const list = productsByVendor.get(row.vendor_id) || [];
    list.push({ name: row.name, category: row.category, isAvailable: row.is_available !== false });
    productsByVendor.set(row.vendor_id, list);
  }

  return {
    market: mapMarketRow(market, vendorRows.length),
    vendors: vendorRows.map((v) => ({
      ...mapVendorRow(v, ratingMap.get(v.id) || DEFAULT_RATING),
      products: productsByVendor.get(v.id) || [],
    })),
  };
}

// Lists every approved vendor with its rating.
export async function fetchVendors() {
  const client = ensureClient();
  const { data: vendors, error } = await client
    .from('vendors')
    .select('*, markets ( name )')
    .eq('is_approved', true)
    .order('name', { ascending: true });
  throwIfError(error);

  const ratingMap = await computeVendorRatingMap(client);
  return (vendors || []).map((v) => mapVendorRow(v, ratingMap.get(v.id) || DEFAULT_RATING));
}

// Loads a vendor page: vendor, its market, products and reviews; null if not found.
export async function fetchVendorDetail(vendorId) {
  const client = ensureClient();
  const { data: vendor, error: vErr } = await client
    .from('vendors')
    .select('*, markets ( * )')
    .eq('id', vendorId)
    .maybeSingle();
  throwIfError(vErr);
  if (!vendor) return null;

  const [{ data: products, error: pErr }, { data: reviews, error: rErr }] = await Promise.all([
    client.from('products').select('*').eq('vendor_id', vendorId).order('created_at', { ascending: false }),
    client.from('reviews').select('*').eq('vendor_id', vendorId).order('created_at', { ascending: false }),
  ]);
  throwIfError(pErr);
  throwIfError(rErr);

  const mappedReviews = (reviews || []).map(mapReviewRow);

  return {
    vendor: mapVendorRow(vendor, summarizeRatings(mappedReviews.map((r) => r.rating))),
    market: vendor.markets ? mapMarketRow(vendor.markets) : null,
    products: (products || []).map(mapProductRow),
    reviews: mappedReviews,
  };
}

// Lists a vendor's products, newest first (used by the vendor dashboard).
export async function fetchProductsByVendor(vendorId) {
  const client = ensureClient();
  const { data, error } = await client
    .from('products')
    .select('*')
    .eq('vendor_id', vendorId)
    .order('created_at', { ascending: false });
  throwIfError(error);
  return (data || []).map(mapProductRow);
}

// Turns what the shopper typed into a search stem that also finds the singular/plural:
// "Tomatoes" → "tomato", "berries" → "berr" (berry), "honeys" → "honey", "peaches" → "peach".
// Words that end in "s" but aren't plurals.
const NOT_PLURAL = new Set(['news', 'molasses', 'swiss', 'hummus', 'asparagus', 'citrus', 'couscous', 'grass', 'glass', 'bus']);

export function searchStem(text) {
  const t = String(text || '')
    .slice(0, 60) // long pastes would make the request URL too long
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // crème → creme, so accents don't block a match
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' .-]/gu, ' ') // keep letters, numbers, apostrophes, hyphens, periods, spaces
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return ''; // only dots/dashes: nothing to search for
  const last = t.split(' ').pop();
  if (NOT_PLURAL.has(last)) return t;
  if (t.length > 4 && t.endsWith('ves')) return t.slice(0, -3); // loaves → loa (loaf), leaves → lea (leaf)
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3);
  if (t.length > 4 && /(oes|ches|shes|xes|sses)$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

// Edit distance between two short words (for "Did you mean…?").
function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

const SEARCH_LIMITS = { products: 60, vendors: 30, markets: 30 };

// Search across products, approved vendors and markets. The matching runs in the database and only
// matches come back (plus the vendors/markets/ratings needed to show them), instead of downloading
// the whole catalogue and filtering in the browser.
export async function searchCatalog(queryText) {
  const client = ensureClient();
  const term = searchStem(queryText);
  if (!term) {
    return { term: '', markets: [], products: [], vendorsById: {}, marketsById: {}, didYouMean: null };
  }

  // PostgREST filter: case-insensitive "contains" on each column, any column may match.
  // Spaces and periods match anything in between, so "st jacobs" finds "St. Jacobs".
  const pattern = term.replace(/[\s.]+/g, '*');
  const like = (...cols) => cols.map((c) => `${c}.ilike."*${pattern}*"`).join(',');

  const [productRes, vendorRes, marketRes] = await Promise.all([
    client.from('products').select('*').or(like('name', 'category', 'description')).limit(SEARCH_LIMITS.products),
    client
      .from('vendors')
      .select('*, markets ( name )')
      .eq('is_approved', true)
      .or(like('name', 'category', 'short_description'))
      .limit(SEARCH_LIMITS.vendors),
    client.from('markets').select('*').or(like('name', 'city', 'region', 'description')).limit(SEARCH_LIMITS.markets),
  ]);
  throwIfError(productRes.error);
  throwIfError(vendorRes.error);
  throwIfError(marketRes.error);

  const productRows = productRes.data || [];
  const vendorRows = [...(vendorRes.data || [])];
  const marketRows = [...(marketRes.data || [])];

  // Vendors at a matching market count as matches too ("st jacobs" lists the stalls there).
  const matchedMarketIds = marketRows.map((m) => m.id);
  if (matchedMarketIds.length) {
    const { data, error } = await client
      .from('vendors')
      .select('*, markets ( name )')
      .eq('is_approved', true)
      .in('market_id', matchedMarketIds)
      .limit(SEARCH_LIMITS.vendors);
    throwIfError(error);
    const already = new Set(vendorRows.map((v) => v.id));
    for (const v of data || []) if (!already.has(v.id)) vendorRows.push(v);
  }

  // Vendors of matching products that didn't match by name themselves.
  const haveVendor = new Set(vendorRows.map((v) => v.id));
  const missingVendorIds = [...new Set(productRows.map((p) => p.vendor_id))].filter((id) => !haveVendor.has(id));
  if (missingVendorIds.length) {
    const { data, error } = await client
      .from('vendors')
      .select('*, markets ( name )')
      .eq('is_approved', true)
      .in('id', missingVendorIds);
    throwIfError(error);
    vendorRows.push(...(data || []));
  }

  // Markets of those vendors, plus ratings for just these vendors.
  const haveMarket = new Set(marketRows.map((m) => m.id));
  const missingMarketIds = [...new Set(vendorRows.map((v) => v.market_id))].filter((id) => id && !haveMarket.has(id));
  const [extraMarkets, ratingMap] = await Promise.all([
    missingMarketIds.length
      ? client.from('markets').select('*').in('id', missingMarketIds).then(({ data, error }) => {
          throwIfError(error);
          return data || [];
        })
      : Promise.resolve([]),
    computeVendorRatingMap(client, vendorRows.map((v) => v.id)),
  ]);

  const matchedMarkets = marketRows.map((row) => mapMarketRow(row, 0));
  const allMarkets = [...matchedMarkets, ...extraMarkets.map((row) => mapMarketRow(row, 0))];
  const matchedVendorIds = new Set([
    ...(vendorRes.data || []).map((v) => v.id),
    ...vendorRows.filter((v) => matchedMarketIds.includes(v.market_id)).map((v) => v.id),
  ]);
  const vendors = vendorRows.map((v) => ({
    ...mapVendorRow(v, ratingMap.get(v.id) || DEFAULT_RATING),
    matched: matchedVendorIds.has(v.id), // matched the search itself, not just through a product
  }));

  const result = {
    term,
    markets: matchedMarkets,
    products: productRows.map(mapProductRow),
    vendorsById: Object.fromEntries(vendors.map((v) => [v.id, v])),
    marketsById: Object.fromEntries(allMarkets.map((m) => [m.id, m])),
    didYouMean: null,
  };

  // Nothing found: suggest the closest real word (handles typos like "hony" → "honey").
  if (!productRows.length && !vendorRows.length && !marketRows.length && term.length >= 3) {
    const [{ data: pNames }, { data: vNames }, { data: mNames }] = await Promise.all([
      client.from('products').select('name').limit(1000),
      client.from('vendors').select('name').eq('is_approved', true).limit(500),
      client.from('markets').select('name').limit(500),
    ]);
    const words = new Set();
    for (const row of [...(pNames || []), ...(vNames || []), ...(mNames || [])]) {
      for (const w of String(row.name || '').toLowerCase().split(/[^\p{L}']+/u)) if (w.length >= 3) words.add(w);
    }
    let best = null;
    let bestDist = term.length <= 4 ? 1 : 2; // allow 1 typo in short words, 2 in longer ones
    for (const w of words) {
      const d = editDistance(term, w);
      if (d <= bestDist && (!best || d < bestDist)) {
        best = w;
        bestDist = d;
      }
    }
    result.didYouMean = best;
  }

  return result;
}

// Order IDs (from the given list) that already have a review, mapped to their rating.
export async function fetchReviewedOrders(orderIds) {
  const client = ensureClient();
  if (!orderIds || orderIds.length === 0) return {};
  const { data, error } = await client.from('reviews').select('order_id, rating').in('order_id', orderIds);
  throwIfError(error);
  return Object.fromEntries((data || []).map((r) => [r.order_id, Number(r.rating)]));
}

// Loads specific products (with their vendor's name) by ID, e.g. for the Favourites page.
export async function fetchProductsByIds(productIds) {
  const client = ensureClient();
  if (!productIds || productIds.length === 0) return [];
  const { data, error } = await client.from('products').select('*, vendors ( name )').in('id', productIds);
  throwIfError(error);
  return (data || []).map((row) => ({ ...mapProductRow(row), vendorName: row.vendors?.name || '' }));
}

// A few real things to search for (in-stock products from different categories) for the empty-results page.
export async function fetchSearchSuggestions(exclude = '', count = 3) {
  const client = ensureClient();
  const { data, error } = await client.from('products').select('name, category, is_available').limit(200);
  if (error) return [];
  const skip = String(exclude).trim().toLowerCase();
  const seenCategory = new Set();
  const picks = [];
  for (const row of data || []) {
    if (row.is_available === false) continue;
    // Short names as they are ("sourdough loaf"); longer ones by their last word ("Heirloom Tomatoes" → "tomatoes").
    const name = String(row.name || '').trim().toLowerCase();
    const word = name.length <= 16 ? name : name.split(/\s+/).pop();
    if (!word || word === skip || seenCategory.has(row.category) || picks.includes(word)) continue;
    seenCategory.add(row.category);
    picks.push(word);
    if (picks.length >= count) break;
  }
  return picks;
}
