/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// How a product is sold: shared by the browser and the Express server (server/models/*.ts import this file),
// so prices, quantity steps and limits are worked out the same way on both sides.

export const SOLD_BY = { EACH: 'each', WEIGHT: 'weight', PIECES: 'weight_pieces' };
export const SOLD_BY_VALUES = Object.values(SOLD_BY);

// Count units for "each" products. "piece" stays for older rows.
export const EACH_UNITS = ['each', 'jar', 'bunch', 'bag', 'dozen', 'loaf', 'box', 'bottle', 'pint', 'basket', 'piece'];
export const WEIGHT_UNITS = ['lb', 'kg'];

// Steps a customer can order weighed products in.
export const WEIGHT_STEPS = { lb: [0.25, 0.5, 1], kg: [0.1, 0.25, 0.5, 1] };
export const DEFAULT_WEIGHT_STEP = { lb: 0.5, kg: 0.25 };

export const CATEGORIES = [
  'Produce',
  'Bakery',
  'Dairy & Eggs',
  'Meat & Fish',
  'Honey & Preserves',
  'Prepared Food',
  'Plants & Flowers',
  'Other',
];
// Old category names still found on existing rows, and what they become when a vendor next edits them.
export const LEGACY_CATEGORIES = { 'Dairy & Cheese': 'Dairy & Eggs', 'Meats & Dairy': 'Meat & Fish' };

// Most a single cart line can hold (items, pieces, or lb/kg).
export const MAX_PER_LINE = 100;
// "Only N left" shows at or below this many.
export const LOW_STOCK_AT = 5;

const round3 = (n) => Math.round(Number(n) * 1000) / 1000;

// Reads a product (client shape, camelCase) and fills in selling defaults.
// Older products have no soldBy: an lb/kg unit means "by weight in whole units", anything else "each".
export function selling(product) {
  const p = product || {};
  const unit = String(p.unit || 'each').trim();
  let soldBy = SOLD_BY_VALUES.includes(p.soldBy) ? p.soldBy : null;
  if (!soldBy) soldBy = WEIGHT_UNITS.includes(unit.toLowerCase()) ? SOLD_BY.WEIGHT : SOLD_BY.EACH;
  const weightUnit = WEIGHT_UNITS.includes(unit.toLowerCase()) ? unit.toLowerCase() : 'lb';
  const step =
    soldBy === SOLD_BY.WEIGHT
      ? Number(p.weightStep) > 0
        ? Number(p.weightStep)
        : p.soldBy
          ? DEFAULT_WEIGHT_STEP[weightUnit]
          : 1
      : 1;
  const approxWeight = soldBy === SOLD_BY.PIECES ? Number(p.approxWeight) || 0 : 0;
  const stockLeft = p.stockLeft == null || p.stockLeft === '' ? null : Math.max(0, Number(p.stockLeft));
  return { soldBy, unit: soldBy === SOLD_BY.EACH ? unit : weightUnit, step, approxWeight, stockLeft };
}

export const isEstimate = (product) => selling(product).soldBy !== SOLD_BY.EACH;

// Largest quantity allowed for one line, given stock (and what's already in the cart).
export function maxQty(product, alreadyInCart = 0) {
  const { stockLeft, step } = selling(product);
  const cap = stockLeft == null ? MAX_PER_LINE : Math.min(MAX_PER_LINE, stockLeft);
  const room = round3(cap - alreadyInCart);
  return Math.max(0, round3(Math.floor(room / step + 1e-9) * step));
}

// Moves a quantity up or down by one step, kept between one step and max.
export function stepQty(product, qty, direction, max = maxQty(product)) {
  const { step } = selling(product);
  const next = round3(Number(qty || step) + direction * step);
  return Math.min(Math.max(step, next), Math.max(step, max));
}

// True when qty is a positive multiple of the product's step and within the per-line limit.
export function isValidQty(product, qty) {
  const { step } = selling(product);
  const q = Number(qty);
  if (!Number.isFinite(q) || q <= 0 || q > MAX_PER_LINE) return false;
  const steps = q / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

// Price in cents for qty of this product (an estimate when sold by weight).
export function lineCents(product, qty) {
  const { soldBy, approxWeight } = selling(product);
  const priceCents = product.priceCents != null ? Number(product.priceCents) : Math.round(Number(product.price) * 100);
  const units = soldBy === SOLD_BY.PIECES ? Number(qty) * approxWeight : Number(qty);
  return Math.round(priceCents * units);
}

const trim = (n) => String(round3(n));
const plural = (word, n) => {
  if (Number(n) === 1 || ['each', 'lb', 'kg'].includes(word)) return word;
  if (word === 'box') return 'boxes';
  if (word === 'bunch') return 'bunches';
  if (word === 'dozen') return 'dozen';
  return `${word}s`;
};

// "3 jars", "1.5 lb", "2 pieces (≈ 1.6 lb)", or "3" for plain "each" items.
export function qtyText(product, qty) {
  const { soldBy, unit, approxWeight } = selling(product);
  if (soldBy === SOLD_BY.WEIGHT) return `${trim(qty)} ${unit}`;
  if (soldBy === SOLD_BY.PIECES) {
    const base = `${trim(qty)} ${plural('piece', qty)}`;
    return approxWeight ? `${base} (≈ ${trim(qty * approxWeight)} ${unit})` : base;
  }
  return unit === 'each' ? trim(qty) : `${trim(qty)} ${plural(unit, qty)}`;
}

// What a stock number means: "12 jars", "8 lb", "6 pieces".
export function stockText(product, n) {
  const { soldBy, unit } = selling(product);
  if (soldBy === SOLD_BY.WEIGHT) return `${trim(n)} ${unit}`;
  if (soldBy === SOLD_BY.PIECES) return `${trim(n)} ${plural('piece', n)}`;
  return unit === 'each' ? `${trim(n)}` : `${trim(n)} ${plural(unit, n)}`;
}

// The unit word a stock field is counted in ("jars", "lb", "pieces", "items").
export function stockUnitWord(product) {
  const { soldBy, unit } = selling(product);
  if (soldBy === SOLD_BY.WEIGHT) return unit;
  if (soldBy === SOLD_BY.PIECES) return 'pieces';
  return unit === 'each' ? 'items' : plural(unit, 2);
}

const money = (cents) => {
  const d = cents / 100;
  return Number.isInteger(d) ? `$${d}` : `$${d.toFixed(2)}`;
};

// "$12 / jar", "$4 each", "$5 / lb", "$30 / lb · ≈ 0.5 lb each".
export function priceLabel(product) {
  const { soldBy, unit, approxWeight } = selling(product);
  const cents = product.priceCents != null ? Number(product.priceCents) : Math.round(Number(product.price) * 100);
  const amount = money(cents);
  if (soldBy === SOLD_BY.PIECES) return `${amount} / ${unit}${approxWeight ? ` · ≈ ${trim(approxWeight)} ${unit} each` : ''}`;
  if (unit === 'each') return `${amount} each`;
  return `${amount} / ${unit}`;
}

// Customer-facing availability: the vendor's switch, and stock above zero when stock is tracked.
export function isInStock(product) {
  if (product.isAvailable === false) return false;
  const { stockLeft, step } = selling(product);
  return stockLeft == null || stockLeft + 1e-9 >= step;
}

export function normalizeCategory(category) {
  if (CATEGORIES.includes(category)) return category;
  return LEGACY_CATEGORIES[category] || 'Produce';
}

export { round3 };
