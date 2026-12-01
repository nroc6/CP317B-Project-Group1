/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Small building blocks shared across Basket pages.

import React from 'react';
import { Link } from 'react-router-dom';
import { priceLabel } from '../lib/selling.js';

// Warm tile colours [background, letter] used for vendor/product tiles instead of photos.
const TILE_COLOURS = [
  ['#F1DFA6', '#6B4E0E'],
  ['#D5E3C8', '#2F5D3A'],
  ['#EBD9C3', '#6E4A26'],
  ['#EFE7D6', '#6B5A3A'],
  ['#F5E6B8', '#6B5410'],
  ['#F2D3C8', '#8A2E1E'],
  ['#EBCB78', '#5E440C'],
  ['#F3E7C4', '#6B5410'],
  ['#C99A5B', '#4A2F0E'],
  ['#E8C46A', '#5E440C'],
];

// Categories get a fixed colour so a market page reads consistently.
const CATEGORY_TILE = {
  Produce: 1,
  Bakery: 2,
  'Honey & Preserves': 0,
  'Dairy & Cheese': 4,
  'Meats & Dairy': 3,
};

function hashIndex(key) {
  let h = 0;
  for (const ch of String(key || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % TILE_COLOURS.length;
}

// Returns [bg, fg] for a vendor/product/market.
export function tileColours(key, category) {
  const idx = category in CATEGORY_TILE ? CATEGORY_TILE[category] : hashIndex(key);
  return TILE_COLOURS[idx];
}

// Square tile with a big first letter, bottom-left (vendor cards, favourites).
export function LetterTile({ name, colourKey, category, size = 88, radius = 12, fontSize, className = '', letter }) {
  const [bg, fg] = tileColours(colourKey || name, category);
  const text = letter ?? String(name || '?').trim().charAt(0).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`flex items-end shrink-0 font-display font-extrabold leading-[0.8] tracking-[-0.04em] box-border ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        padding: Math.round(size * 0.11),
        background: bg,
        color: fg,
        fontSize: fontSize || Math.round(size * 0.5),
      }}
    >
      {text}
    </span>
  );
}

// Round avatar version of the letter tile (search results).
export function LetterAvatar({ name, colourKey, category, size = 52 }) {
  const [bg, fg] = tileColours(colourKey || name, category);
  return (
    <span
      aria-hidden="true"
      className="rounded-full flex items-center justify-center font-display font-extrabold shrink-0"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.42) }}
    >
      {String(name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

// Product photo when the vendor uploaded one, otherwise the plain colour square.
export function ProductThumb({ product, size = 72, radius = 12 }) {
  if (product?.imageUrl) {
    return (
      <img
        src={product.imageUrl}
        alt=""
        loading="lazy"
        className="shrink-0 block object-cover bg-soft"
        style={{ width: size, height: size, borderRadius: radius }}
      />
    );
  }
  // Cart lines carry the product's id as productId (their own id is the cart line's), so the colour matches.
  return <ProductTile id={product?.productId || product?.id} size={size} radius={radius} />;
}

// Plain colour square for a product (no photo).
export function ProductTile({ id, size = 72, radius = 12 }) {
  const [bg] = tileColours(id);
  return <span aria-hidden="true" className="shrink-0 block" style={{ width: size, height: size, borderRadius: radius, background: bg }} />;
}

// Numbered circle used for markets in lists and on maps.
export function MarketBadge({ n, active = false, size = 28 }) {
  return (
    <span
      className={`rounded-full flex items-center justify-center text-[13px] font-semibold shrink-0 ${
        active ? 'bg-brand text-white' : 'bg-white text-ink shadow-[inset_0_0_0_1.5px_#1C1B17]'
      }`}
      style={{ width: size, height: size }}
    >
      {n}
    </span>
  );
}

export function HeartIcon({ filled = false, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z" />
    </svg>
  );
}

export function SearchIcon({ size = 16, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

// "♡ Favourite" toggle: outlined when off, solid green when on.
export function FavouriteButton({ active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`bk-btn px-[18px] ${
        active ? 'bg-brand text-white border border-brand' : 'bg-white text-ink border-[1.5px] border-ink hover:bg-soft'
      }`}
    >
      <HeartIcon filled={active} />
      {active ? 'Favourited' : 'Favourite'}
    </button>
  );
}

// "‹ Back to map" link.
export function BackLink({ to, children }) {
  return (
    <Link to={to} className="self-start inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 6l-6 6 6 6" />
      </svg>
      {children}
    </Link>
  );
}

// "★★★★☆" with the empty stars greyed out.
export function Stars({ rating }) {
  const r = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return (
    <span aria-label={`${r} out of 5`}>
      {'★'.repeat(r)}
      <span className="text-line-3">{'★'.repeat(5 - r)}</span>
    </span>
  );
}

// "★ 4.6", or "New" when a vendor has no reviews yet.
export function ratingText(vendor) {
  if (!vendor || !vendor.reviewCount) return 'New';
  return `★ ${Number(vendor.rating).toFixed(1)}`;
}

// "$12 / jar", "$4 each", "$5 / lb", "$30 / lb · ≈ 0.5 lb each".
export function priceText(product) {
  return priceLabel(product);
}

export const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// Standard page column.
export function Page({ children, className = '', width = 'max-w-[1200px]' }) {
  return <main className={`${width} mx-auto w-full box-border px-7 pt-9 pb-16 flex flex-col ${className}`}>{children}</main>;
}

// Page title + optional subtitle.
export function PageTitle({ title, subtitle }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="h-page m-0">{title}</h1>
      {subtitle && <p className="m-0 text-muted">{subtitle}</p>}
    </div>
  );
}

export function PageLoading() {
  return (
    <Page className="gap-6">
      <div className="h-12 w-80 bg-soft rounded-lg animate-pulse" />
      <div className="h-40 bg-soft rounded-[14px] animate-pulse" />
      <div className="h-40 bg-soft rounded-[14px] animate-pulse" />
    </Page>
  );
}

export function PageMessage({ title, body, action }) {
  return (
    <Page className="items-center text-center gap-3 pt-24">
      <h1 className="font-display font-bold text-3xl m-0">{title}</h1>
      {body && <p className="text-muted m-0 max-w-md">{body}</p>}
      <div className="pt-3">{action || <Link to="/" className="bk-btn-primary">Back to markets</Link>}</div>
    </Page>
  );
}

// Empty-state line used inside lists.
export function EmptyNote({ children }) {
  return <p className="m-0 py-8 text-center text-muted border border-dashed border-line-2 rounded-[14px]">{children}</p>;
}
