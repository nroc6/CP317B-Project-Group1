/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { HeartIcon, ProductThumb, money, priceText } from './ui.jsx';
import { LOW_STOCK_AT, SOLD_BY, isEstimate, isInStock, lineCents, qtyText, selling, stockText } from '../lib/selling.js';

// One product on a vendor's page: photo, name, price, stock note, quantity stepper and "Add to cart".
// Also drawn (with preview) in the vendor dashboard so vendors see exactly what shoppers see.
// Lays out by its own width (container query), so it stacks in a phone screen or a narrow preview.
export default function ProductRow({ product: p, qty, room, onStep, onAdd, added, fav, onFav, preview = false, ownStall = false, inCartText = '' }) {
  const rules = selling(p);
  const inStock = isInStock(p);
  const canAdd = inStock && room >= rules.step - 1e-9;
  const low = inStock && rules.stockLeft != null && rules.stockLeft <= LOW_STOCK_AT * rules.step;
  const stepperText = rules.soldBy === SOLD_BY.WEIGHT ? qtyText(p, qty) : String(qty);

  return (
    <li className="@container border-b border-line list-none">
      <div className="flex flex-wrap items-center gap-x-[18px] gap-y-3 py-[18px]">
        <span className="flex items-center gap-4 flex-[1_1_240px] min-w-0">
          {p.imageUrl && (
            <>
              <span className="@md:hidden"><ProductThumb product={p} size={56} radius={10} /></span>
              <span className="hidden @md:block"><ProductThumb product={p} size={72} /></span>
            </>
          )}
          <span className="flex flex-col gap-0.5 min-w-0">
            <span className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-[17px] truncate">{p.name || 'Product name'}</span>
              {onFav && !ownStall && (
                <button
                  type="button"
                  aria-label={fav ? `Remove ${p.name} from favourites` : `Save ${p.name}`}
                  aria-pressed={fav}
                  onClick={preview ? undefined : onFav}
                  className={`p-1 shrink-0 cursor-pointer ${fav ? 'text-brand' : 'text-faint hover:text-ink'}`}
                >
                  <HeartIcon filled={fav} size={15} />
                </button>
              )}
            </span>
            <span className="text-[15px] tabular whitespace-nowrap">{priceText(p)}</span>
            <span className="text-[13px] text-muted">
              {!inStock ? (
                'Sold out this week'
              ) : (
                <>
                  {p.category}
                  {low && <span className="text-danger font-semibold"> · Only {stockText(p, rules.stockLeft)} left</span>}
                </>
              )}
            </span>
          </span>
        </span>

        {ownStall ? (
          <span className="text-sm text-muted">Your stall · <Link to="/dashboard" className="text-brand font-semibold">Edit in dashboard</Link></span>
        ) : inStock ? (
          <span className="flex flex-col items-stretch gap-1.5 flex-[1_1_100%] @md:flex-none">
            <span className="flex items-center gap-2.5">
              <span className="flex items-center h-11 border border-line-2 rounded-[10px] bg-white shrink-0">
                <button type="button" aria-label="Less" onClick={() => onStep(-1)} disabled={(!canAdd && !preview) || qty - rules.step < rules.step - 1e-9} className="w-10 h-[42px] text-lg cursor-pointer disabled:text-faint disabled:cursor-default">−</button>
                <span className={`${rules.soldBy === SOLD_BY.WEIGHT ? 'min-w-14' : 'min-w-5'} text-center font-semibold tabular whitespace-nowrap`}>{stepperText}</span>
                <button type="button" aria-label="More" onClick={() => onStep(1)} disabled={(!canAdd && !preview) || qty + rules.step > room + 1e-9} className="w-10 h-[42px] text-lg cursor-pointer disabled:text-faint disabled:cursor-default">+</button>
              </span>
              <button
                type="button"
                onClick={preview ? undefined : onAdd}
                disabled={!canAdd && !preview}
                title={preview ? 'Preview only' : undefined}
                className={`${added ? 'bk-btn-done' : 'bk-btn-primary'} flex-1 @md:flex-none @md:min-w-[116px] disabled:opacity-50`}
              >
                {!canAdd && !preview ? 'Max in cart' : added ? `Add ${stepperText} more` : 'Add to cart'}
              </button>
            </span>
            {inCartText && <span className="text-xs font-semibold text-brand @md:text-right">✓ {inCartText}</span>}
            {isEstimate(p) && lineCents(p, qty) > 0 && (
              <span className="text-xs text-muted @md:text-right">
                ≈ {money(lineCents(p, qty) / 100)}{rules.soldBy === SOLD_BY.PIECES && ` for ${qtyText(p, qty)}`} · weighed at pickup
              </span>
            )}
          </span>
        ) : (
          <span className="text-sm text-muted">Unavailable</span>
        )}
      </div>
    </li>
  );
}
