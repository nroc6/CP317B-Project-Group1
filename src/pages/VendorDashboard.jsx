/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { fetchProductsByVendor } from '../data.js';
import { apiRequest } from '../lib/supabase.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useConfirm } from '../context/ConfirmContext.jsx';
import WorkspaceShell from '../components/WorkspaceShell.jsx';
import { LetterTile, ProductThumb, priceText, money } from '../components/ui.jsx';
import ProductRow from '../components/ProductRow.jsx';
import {
  CATEGORIES,
  DEFAULT_WEIGHT_STEP,
  EACH_UNITS,
  SOLD_BY,
  WEIGHT_STEPS,
  WEIGHT_UNITS,
  isInStock,
  maxQty,
  normalizeCategory,
  qtyText,
  selling,
  stepQty,
  stockText,
  stockUnitWord,
} from '../lib/selling.js';

const EMPTY_FORM = {
  name: '',
  category: 'Produce',
  soldBy: SOLD_BY.EACH,
  unit: 'each',
  price: '',
  weightStep: DEFAULT_WEIGHT_STEP.lb,
  approxWeight: '',
  weeklyStock: '',
  stockLeft: '',
  isAvailable: true,
  description: '',
  imageUrl: null,
};

const NAV = [
  { id: 'overview', label: 'Overview' },
  { id: 'products', label: 'Products' },
  { id: 'orders', label: 'Orders' },
  { id: 'profile', label: 'Stall profile' },
];

const STATUS_LABEL = { awaiting_pickup: 'Pending', completed: 'Picked up', cancelled: 'Cancelled', no_show: 'Missed pickup' };

const itemsLine = (o) =>
  o.items
    .map((i) => {
      const shape = { unit: i.unit, soldBy: i.soldBy };
      return selling(shape).soldBy === SOLD_BY.EACH && i.unit === 'each' ? `${i.name} × ${i.quantity}` : `${i.name} ${qtyText(shape, i.quantity)}`;
    })
    .join(' · ');

const sectionTitle = 'm-0 font-display font-bold text-2xl tracking-[-0.03em]';

const SOLD_BY_OPTIONS = [
  { id: SOLD_BY.EACH, label: 'Each', hint: 'Fixed price per jar, bunch, loaf…' },
  { id: SOLD_BY.WEIGHT, label: 'By weight', hint: 'Price per lb/kg; shopper picks the amount' },
  { id: SOLD_BY.PIECES, label: 'By weight, in pieces', hint: 'Steaks, cheese wedges: priced by weight, ordered by piece' },
];

// Product (camelCase) → form values.
function formFromProduct(p) {
  const rules = selling(p);
  const blank = (v) => (v == null ? '' : String(v));
  return {
    ...EMPTY_FORM,
    name: p.name || '',
    category: normalizeCategory(p.category),
    soldBy: rules.soldBy,
    unit: rules.soldBy === SOLD_BY.EACH && !EACH_UNITS.includes(rules.unit) ? 'each' : rules.unit,
    price: p.price != null ? String(p.price) : '',
    weightStep: rules.soldBy === SOLD_BY.WEIGHT ? rules.step : DEFAULT_WEIGHT_STEP[rules.unit] || DEFAULT_WEIGHT_STEP.lb,
    approxWeight: blank(p.approxWeight),
    weeklyStock: blank(p.weeklyStock),
    stockLeft: blank(p.stockLeft),
    isAvailable: p.isAvailable !== false,
    description: p.description || '',
    imageUrl: p.imageUrl || null,
  };
}

// Form values → the product shape ProductRow and selling.js read (for the live preview).
function productFromForm(form, isNew, photoPreview) {
  const price = parseFloat(form.price);
  const stock = isNew ? form.weeklyStock : form.stockLeft;
  return {
    id: 'preview',
    name: form.name.trim() || 'Product name',
    category: form.category,
    price: price > 0 ? price : 0,
    priceCents: price > 0 ? Math.round(price * 100) : 0,
    unit: form.unit,
    soldBy: form.soldBy,
    weightStep: Number(form.weightStep),
    approxWeight: parseFloat(form.approxWeight) || 0,
    stockLeft: stock === '' ? null : Number(stock),
    isAvailable: form.isAvailable,
    imageUrl: photoPreview !== undefined ? photoPreview : form.imageUrl,
  };
}

// Shrinks a chosen photo to at most 1200px on its long side and returns a JPEG data URL.
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error('Choose a photo (JPEG, PNG or WebP).'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // transparent PNGs would otherwise turn black as JPEG
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file couldn't be read as a photo."));
    };
    img.src = url;
  });
}

// Right-hand side panel for adding, editing or duplicating a product, with a live shopper preview.
// `features` is false until the database update (migration) has run: stock, weights and photos are hidden then.
function ProductPanel({ mode, initial, onSave, onClose, saving, features = true }) {
  const [form, setForm] = useState(initial);
  const [photo, setPhoto] = useState(undefined); // undefined = unchanged, null = removed, string = new data URL
  const [photoError, setPhotoError] = useState('');
  const [previewQty, setPreviewQty] = useState(null); // amount picked in the preview stepper
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const confirm = useConfirm();
  const isNew = mode !== 'edit';
  const set = (k, v) => {
    setError('');
    setForm((f) => ({ ...f, [k]: v }));
  };

  // Closing with unsaved changes asks first, so a stray Escape or backdrop click doesn't lose work.
  const dirty = photo !== undefined || JSON.stringify(form) !== JSON.stringify(initial);
  const requestClose = async () => {
    if (dirty && !(await confirm({ title: 'Discard your changes?', body: "What you've typed in this panel won't be saved.", confirmLabel: 'Discard', danger: true }))) return;
    onClose();
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    const opener = document.activeElement; // give focus back to whatever opened the panel
    const onKey = (e) => e.key === 'Escape' && requestCloseRef.current();
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, []);

  const setSoldBy = (soldBy) =>
    setForm((f) => {
      if (soldBy === f.soldBy) return f;
      const weighed = soldBy !== SOLD_BY.EACH;
      const unit = weighed ? (WEIGHT_UNITS.includes(f.unit) ? f.unit : 'lb') : EACH_UNITS.includes(f.unit) ? f.unit : 'each';
      return { ...f, soldBy, unit, weightStep: DEFAULT_WEIGHT_STEP[unit] || 1 };
    });
  const setWeightUnit = (unit) => setForm((f) => ({ ...f, unit, weightStep: DEFAULT_WEIGHT_STEP[unit] }));

  const pickPhoto = async (file) => {
    if (!file) return;
    setPhotoError('');
    try {
      setPhoto(await resizePhoto(file));
    } catch (err) {
      setPhotoError(err.message);
    }
  };

  const preview = productFromForm(form, isNew, photo);
  const unitWord = stockUnitWord(preview);
  const weighed = form.soldBy !== SOLD_BY.EACH;
  const shownPhoto = photo !== undefined ? photo : form.imageUrl;

  const submit = (e) => {
    e.preventDefault();
    setError('');
    const price = parseFloat(form.price);
    if (!form.name.trim()) return setError('Give the product a name.');
    if (!(price > 0)) return setError('Enter a price above $0.');
    if (price > 10000) return setError('That price looks too high. Check for a typo.');
    if (form.soldBy === SOLD_BY.PIECES && !(parseFloat(form.approxWeight) > 0)) return setError(`Enter about how much one piece weighs (in ${form.unit}).`);
    const wholeOnly = form.soldBy !== SOLD_BY.WEIGHT;
    for (const [k, label] of [['weeklyStock', 'Amount per market day'], ['stockLeft', 'Amount left']]) {
      if (form[k] === '') continue;
      const n = Number(form[k]);
      if (!(n >= 0)) return setError(`${label} can't be negative.`);
      if (wholeOnly && !Number.isInteger(n)) return setError(`${label} must be a whole number of ${unitWord}.`);
    }
    onSave(form, photo);
  };

  const fieldGroup = 'flex flex-col gap-3 pb-6 border-b border-line';
  const groupTitle = 'm-0 text-[13px] font-semibold tracking-[0.06em] uppercase text-muted';

  return (
    <div className="fixed inset-0 z-[1300] flex justify-end" role="dialog" aria-modal="true" aria-labelledby="product-panel-title">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={requestClose} className="absolute inset-0 bg-ink/35 cursor-default" />
      <form onSubmit={submit} noValidate className="relative w-full max-w-[920px] h-full bg-paper shadow-[-12px_0_40px_rgba(28,27,23,.18)] flex flex-col">
        <header className="flex items-center justify-between gap-4 px-7 py-5 border-b border-line">
          <h2 id="product-panel-title" className="m-0 font-display font-extrabold text-[28px] tracking-[-0.03em]">
            {mode === 'edit' ? `Edit ${initial.name}` : mode === 'duplicate' ? 'Duplicate product' : 'Add product'}
          </h2>
          <button type="button" onClick={requestClose} aria-label="Close panel" className="w-10 h-10 rounded-full text-2xl leading-none text-ink-3 hover:bg-soft cursor-pointer">×</button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="flex flex-wrap gap-8 px-7 py-6 items-start">
            <div className="flex-[1_1_380px] min-w-0 flex flex-col gap-6">
              {!features && (
                <p className="m-0 px-4 py-3 rounded-[10px] bg-soft text-sm text-ink-2">
                  Photos, stock limits and selling by weight turn on once the database update has been run. Until then, products save the simple way.
                </p>
              )}
              {/* Photo */}
              {features && (
              <section className={fieldGroup}>
                <h3 className={groupTitle}>Photo</h3>
                <div className="flex items-center gap-4">
                  {shownPhoto ? (
                    <img src={shownPhoto} alt="" className="w-24 h-24 rounded-xl object-cover bg-soft" />
                  ) : (
                    <span className="w-24 h-24 rounded-xl border border-dashed border-line-2 flex items-center justify-center text-xs text-muted text-center px-2">No photo</span>
                  )}
                  <div className="flex flex-col items-start gap-1.5">
                    <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
                    <button type="button" onClick={() => fileRef.current?.click()} className="bk-btn-secondary h-10">{shownPhoto ? 'Change photo' : 'Upload photo'}</button>
                    {shownPhoto && (
                      <button type="button" onClick={() => setPhoto(null)} className="text-sm text-muted underline cursor-pointer hover:text-ink">Remove photo</button>
                    )}
                    <span className="text-xs text-muted">Shoppers buy with their eyes. A clear photo on a plain background works best.</span>
                    {mode === 'duplicate' && !shownPhoto && <span className="text-xs text-muted">Photos aren't copied when duplicating.</span>}
                    {photoError && <span className="text-xs text-danger">{photoError}</span>}
                  </div>
                </div>
              </section>
              )}

              {/* Basics */}
              <section className={fieldGroup}>
                <h3 className={groupTitle}>Basics</h3>
                <label className="bk-label">
                  Product name
                  <input className="bk-input font-normal" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} placeholder="e.g. Heirloom Tomatoes" autoFocus />
                </label>
                <label className="bk-label">
                  Category
                  <select className="bk-input font-normal" value={form.category} onChange={(e) => set('category', e.target.value)}>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
              </section>

              {/* How it's sold */}
              <section className={fieldGroup}>
                <h3 className={groupTitle}>How it's sold</h3>
                {features && (
                <div role="radiogroup" aria-label="Sold by" className="grid grid-cols-3 gap-2">
                  {SOLD_BY_OPTIONS.map((o) => {
                    const on = form.soldBy === o.id;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setSoldBy(o.id)}
                        className={`flex flex-col gap-1 text-left p-3 rounded-[10px] border cursor-pointer ${on ? 'border-brand bg-brand-soft shadow-[inset_0_0_0_1px_var(--color-brand)]' : 'border-line-2 bg-white hover:border-ink-3'}`}
                      >
                        <span className="font-semibold text-sm">{o.label}</span>
                        <span className="text-xs text-muted leading-snug">{o.hint}</span>
                      </button>
                    );
                  })}
                </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label className="bk-label">
                    {weighed ? `Price per ${form.unit}` : form.unit === 'each' ? 'Price per item' : `Price per ${form.unit}`}
                    <span className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">$</span>
                      <input className="bk-input font-normal w-full pl-7" type="number" min="0.01" max="10000" step="0.01" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} placeholder="0.00" />
                    </span>
                  </label>
                  {!features ? (
                    <label className="bk-label">
                      Sold as
                      <select className="bk-input font-normal" value={form.unit} onChange={(e) => set('unit', e.target.value)}>
                        {[...EACH_UNITS, ...WEIGHT_UNITS].map((u) => <option key={u} value={u}>{u === 'each' ? 'Single item (each)' : u}</option>)}
                      </select>
                    </label>
                  ) : weighed ? (
                    <label className="bk-label">
                      Weight unit
                      <select className="bk-input font-normal" value={form.unit} onChange={(e) => setWeightUnit(e.target.value)}>
                        {WEIGHT_UNITS.map((u) => <option key={u} value={u}>{u === 'lb' ? 'Pounds (lb)' : 'Kilograms (kg)'}</option>)}
                      </select>
                    </label>
                  ) : (
                    <label className="bk-label">
                      Sold as
                      <select className="bk-input font-normal" value={form.unit} onChange={(e) => set('unit', e.target.value)}>
                        {EACH_UNITS.map((u) => <option key={u} value={u}>{u === 'each' ? 'Single item (each)' : u}</option>)}
                      </select>
                    </label>
                  )}
                </div>

                {features && form.soldBy === SOLD_BY.WEIGHT && (
                  <label className="bk-label">
                    Shoppers order in steps of
                    <select className="bk-input font-normal" value={form.weightStep} onChange={(e) => set('weightStep', Number(e.target.value))}>
                      {WEIGHT_STEPS[form.unit].map((st) => <option key={st} value={st}>{st} {form.unit}</option>)}
                    </select>
                  </label>
                )}
                {features && form.soldBy === SOLD_BY.PIECES && (
                  <label className="bk-label">
                    One piece weighs about ({form.unit})
                    <input className="bk-input font-normal" type="number" min="0.01" max="50" step="0.01" inputMode="decimal" value={form.approxWeight} onChange={(e) => set('approxWeight', e.target.value)} placeholder={form.unit === 'lb' ? 'e.g. 0.8' : 'e.g. 0.4'} />
                  </label>
                )}
                {features && weighed && (
                  <p className="m-0 text-xs text-muted">Shoppers see an estimated price. You weigh it at the stall and charge the real amount at pickup.</p>
                )}
              </section>

              {/* Stock */}
              <section className={fieldGroup}>
                <h3 className={groupTitle}>{features ? 'Stock' : 'Availability'}</h3>
                {features && (
                <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="bk-label">
                    Usual amount per market day
                    <span className="relative">
                      <input className="bk-input font-normal w-full pr-16" type="number" min="0" step={form.soldBy === SOLD_BY.WEIGHT ? form.weightStep : 1} value={form.weeklyStock} onChange={(e) => set('weeklyStock', e.target.value)} placeholder="No limit" />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">{unitWord}</span>
                    </span>
                  </label>
                  {!isNew && (
                    <label className="bk-label">
                      Left right now
                      <span className="relative">
                        <input className="bk-input font-normal w-full pr-16" type="number" min="0" step={form.soldBy === SOLD_BY.WEIGHT ? form.weightStep : 1} value={form.stockLeft} onChange={(e) => set('stockLeft', e.target.value)} placeholder="No limit" />
                        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">{unitWord}</span>
                      </span>
                    </label>
                  )}
                </div>
                <p className="m-0 text-xs text-muted">
                  Pre-orders stop automatically when it runs out. "Restock for next market day" refills it to the usual amount. Leave blank for no limit.
                </p>
                </>
                )}
                <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                  <input type="checkbox" checked={form.isAvailable} onChange={(e) => set('isAvailable', e.target.checked)} className="w-4 h-4 accent-brand" />
                  Available this week
                </label>
              </section>

              {/* Description */}
              <section className="flex flex-col gap-3">
                <label className="bk-label">
                  Description <span className="font-normal text-muted">(optional)</span>
                  <textarea className="bk-input font-normal h-auto py-2.5" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={1000} placeholder="Variety, how it's grown, best uses…" />
                </label>
              </section>
            </div>

            {/* Live preview */}
            <aside className="flex-[1_1_300px] max-w-[360px] flex flex-col gap-2.5 sticky top-0">
              <h3 className={groupTitle}>Shoppers see</h3>
              <div className="rounded-2xl border border-line bg-white px-4">
                <ul className="m-0 p-0 [&>li:last-child]:border-b-0">
                  {(() => {
                    // Kept valid when the step or stock changes while typing.
                    const step = selling(preview).step;
                    const room = Math.max(step, maxQty(preview));
                    const q = Math.min(Math.max(step, previewQty ?? step), room);
                    const shown = Math.round(Math.round(q / step) * step * 1000) / 1000 || step;
                    return (
                      <ProductRow
                        product={preview}
                        qty={shown}
                        room={room}
                        onStep={(dir) => setPreviewQty(stepQty(preview, shown, dir, room))}
                        preview
                      />
                    );
                  })()}
                </ul>
              </div>
              <p className="m-0 text-xs text-muted">Updates as you type. Try the − / + to see the price shoppers get. This is the phone-size view of your stall page.</p>
            </aside>
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-3 px-7 py-4 border-t border-line bg-paper">
          <button type="submit" disabled={saving} className="bk-btn-primary min-w-[140px]">{saving ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Add product'}</button>
          <button type="button" onClick={requestClose} className="bk-btn-secondary">Cancel</button>
          {error && <p className="m-0 text-sm text-danger" role="alert">{error}</p>}
        </footer>
      </form>
    </div>
  );
}

// Price that turns into an input when clicked: Enter or leaving the box saves, Escape cancels.
function InlinePrice({ product, onSave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const done = useRef(false); // Enter/Escape and the blur that follows must only act once
  const confirm = useConfirm();
  const unit = selling(product).unit;
  const start = () => {
    done.current = false;
    setValue(String(product.price));
    setEditing(true);
  };
  const finish = async (save) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    const n = Math.round(parseFloat(value) * 100) / 100;
    if (!save || !(n > 0) || n === product.price) return;
    // A big jump is usually a typo (e.g. 4.25 typed onto 3.50 → 4253.50).
    if (n > product.price * 5 || n < product.price / 5) {
      const ok = await confirm({
        title: `Change ${product.name} to $${n.toFixed(2)}?`,
        body: `That's a big change from $${Number(product.price).toFixed(2)}. Check it isn't a typo.`,
        confirmLabel: 'Change price',
      });
      if (!ok) return;
    }
    onSave(n);
  };
  if (!editing) {
    return (
      <button type="button" onClick={start} title="Click to change the price" className="p-0 tabular text-ink-2 underline decoration-dotted decoration-line-3 underline-offset-4 cursor-pointer hover:text-ink">
        {priceText(product)}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      $
      <input
        autoFocus
        type="text"
        inputMode="decimal"
        value={value}
        onFocus={(e) => e.target.select()} // typing replaces the old price instead of adding to it
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); finish(true); }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
        }}
        aria-label={`New price for ${product.name}`}
        className="w-20 h-8 px-2 border border-ink rounded-md tabular text-ink bg-white"
      />
      <span className="text-muted">{unit === 'each' ? 'each' : `/ ${unit}`}</span>
    </span>
  );
}

// /dashboard — vendor workspace: pre-order totals per market day, products and incoming orders.
export default function VendorDashboard() {
  const { user, accessToken, authLoading, isVendor, isAuthenticated, orders, transitionOrderStatus } = useAuth();
  const { addToast } = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [section, setSection] = useState('overview');
  const [products, setProducts] = useState([]);
  const [panel, setPanel] = useState(null); // null | { mode: 'new' | 'edit' | 'duplicate', product? }
  const [restocking, setRestocking] = useState(false);
  // False until the database update (migration) has run; then stock, weights and photos switch on.
  const [features, setFeatures] = useState(true);
  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => active && h && setFeatures(h.sellingFeatures !== false))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [saving, setSaving] = useState(false);
  const [day, setDay] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) navigate('/login', { state: { from: { pathname: '/dashboard' } } });
    else if (!isVendor) {
      addToast('The vendor dashboard is only for vendor accounts.', 'info');
      navigate('/');
    }
  }, [authLoading, isAuthenticated, isVendor, navigate, addToast]);

  const vendorId = user?.vendorId || '';
  const isApproved = Boolean(user?.isApproved);

  useEffect(() => {
    if (!vendorId) return;
    let active = true;
    fetchProductsByVendor(vendorId)
      .then((rows) => active && setProducts(rows))
      .catch((err) => active && addToast(err.message || 'Could not load your products.', 'error'));
    return () => {
      active = false;
    };
  }, [vendorId, addToast]);

  const vendorOrders = useMemo(() => orders.filter((o) => o.vendorId === vendorId), [orders, vendorId]);
  const pending = useMemo(() => vendorOrders.filter((o) => o.status === 'awaiting_pickup'), [vendorOrders]);

  // Market days that have pending pre-orders, e.g. "St. Jacobs — Sat, Dec 5".
  const days = useMemo(() => [...new Set(pending.map((o) => o.pickupWindow))], [pending]);
  const selectedDay = days.includes(day) ? day : days[0] || '';
  const dayOrders = pending.filter((o) => o.pickupWindow === selectedDay);

  // Quantity pre-ordered per product for the selected day (totals only — no customer names).
  const totals = useMemo(() => {
    const map = new Map();
    for (const o of dayOrders) {
      for (const i of o.items) {
        const t = map.get(i.id) || { id: i.id, name: i.name, unit: i.unit, soldBy: i.soldBy, qty: 0 };
        t.qty = Math.round((t.qty + i.quantity) * 1000) / 1000;
        map.set(i.id, t);
      }
    }
    const rows = [...map.values()].sort((a, b) => b.qty - a.qty);
    const max = Math.max(1, ...rows.map((r) => r.qty));
    return rows.map((r) => ({ ...r, pct: `${Math.round((r.qty / max) * 100)}%` }));
  }, [dayOrders]);

  if (authLoading || !isAuthenticated || !isVendor) return null;

  const closePanel = () => setPanel(null);

  const replaceProduct = (product) => setProducts((prev) => prev.map((x) => (x.id === product.id ? product : x)));

  const saveProduct = async (form, photo) => {
    setSaving(true);
    const isEdit = panel?.mode === 'edit';
    const num = (v) => (v === '' || v == null ? null : Number(v));
    // Before the database update there's no "how it's sold" choice: lb/kg means by weight in whole units.
    const soldBy = features ? form.soldBy : WEIGHT_UNITS.includes(form.unit) ? SOLD_BY.WEIGHT : SOLD_BY.EACH;
    const body = {
      name: form.name.trim(),
      price: parseFloat(form.price),
      category: form.category,
      soldBy,
      unit: form.unit,
      weightStep: soldBy === SOLD_BY.WEIGHT ? (features ? Number(form.weightStep) : 1) : null,
      approxWeight: soldBy === SOLD_BY.PIECES ? parseFloat(form.approxWeight) : null,
      weeklyStock: num(form.weeklyStock),
      description: form.description.trim(),
      isAvailable: form.isAvailable,
    };
    if (isEdit) {
      // Only send "left right now" if the vendor changed it (or switched how it's sold), along with the
      // number the form started from, so a pre-order made while the form was open isn't overwritten.
      const was = panel.product.stockLeft ?? null;
      const now = num(form.stockLeft);
      if (now !== was || form.soldBy !== selling(panel.product).soldBy) {
        body.stockLeft = now;
        body.stockLeftWas = was;
      }
    }
    if (isEdit && photo === null) body.imageUrl = null;
    try {
      let product;
      if (isEdit) {
        product = (await apiRequest(`/api/products/${encodeURIComponent(panel.product.id)}`, { method: 'PATCH', body: JSON.stringify(body) }, accessToken)).product;
      } else {
        product = (await apiRequest('/api/products', { method: 'POST', body: JSON.stringify(body) }, accessToken)).product;
      }
      if (features && typeof photo === 'string') {
        try {
          product = (await apiRequest(`/api/products/${encodeURIComponent(product.id)}/image`, { method: 'POST', body: JSON.stringify({ dataUrl: photo }) }, accessToken)).product;
        } catch (err) {
          addToast(`Saved ${product.name}, but the photo didn't upload: ${err.message}`, 'error');
        }
      }
      if (isEdit) replaceProduct(product);
      else setProducts((prev) => [product, ...prev]);
      addToast(isEdit ? `Saved ${product.name}.` : `Added ${product.name}.`);
      setPanel(null);
    } catch (err) {
      addToast(err.message || 'Could not save the product.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const savePrice = async (p, price) => {
    try {
      const res = await apiRequest(`/api/products/${encodeURIComponent(p.id)}`, { method: 'PATCH', body: JSON.stringify({ price }) }, accessToken);
      replaceProduct(res.product);
      addToast(`${p.name} is now ${priceText(res.product)}.`);
    } catch (err) {
      addToast(err.message || 'Could not change the price.', 'error');
    }
  };

  const restockAll = async () => {
    const ok = await confirm({
      title: 'Restock for next market day?',
      body: 'Every product with a usual amount goes back to that amount. Products you marked sold out stay off. Use this after a market day, once pickups are done.',
      confirmLabel: 'Restock',
    });
    if (!ok) return;
    setRestocking(true);
    try {
      const res = await apiRequest('/api/products/restock', { method: 'POST' }, accessToken);
      setProducts(res.products);
      addToast('Restocked. Your stall is ready for the next market day.');
    } catch (err) {
      addToast(err.message || 'Could not restock.', 'error');
    } finally {
      setRestocking(false);
    }
  };

  const toggleAvailable = async (p) => {
    try {
      const res = await apiRequest(`/api/products/${encodeURIComponent(p.id)}`, { method: 'PATCH', body: JSON.stringify({ isAvailable: !p.isAvailable }) }, accessToken);
      replaceProduct(res.product);
    } catch (err) {
      addToast(err.message || 'Could not update the product.', 'error');
    }
  };

  const removeProduct = async (p) => {
    const ok = await confirm({
      title: `Remove ${p.name}?`,
      body: 'It disappears from your stall page. Past orders keep their details.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/products/${encodeURIComponent(p.id)}`, { method: 'DELETE' }, accessToken);
      setProducts((prev) => prev.filter((x) => x.id !== p.id));
      addToast(`Removed ${p.name}.`);
    } catch (err) {
      addToast(err.message || 'Could not remove the product.', 'error');
    }
  };

  const transition = async (o, status) => {
    if (status === 'no_show') {
      const ok = await confirm({
        title: `Mark ${o.customerName?.split(' ')[0] || 'this customer'}'s order as a no-show?`,
        body: `Order ${o.id} closes as a missed pickup. This can't be undone.`,
        confirmLabel: 'Mark no-show',
        cancelLabel: 'Keep order open',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await transitionOrderStatus(o.id, status);
      addToast(status === 'completed' ? `${o.id} marked picked up.` : `${o.id} marked as missed.`);
    } catch (err) {
      addToast(err.message || 'Could not update the order.', 'error');
    }
  };

  const identity = (
    <div className="flex items-center gap-2.5">
      <LetterTile name={user.vendorName || 'V'} colourKey={vendorId} size={36} radius={8} fontSize={18} className="!items-center !justify-center !p-0" />
      <span className="flex flex-col leading-tight">
        <span className="font-semibold text-sm">{user.vendorName || 'Your stall'}</span>
        <span className="text-xs text-side-muted">{user.marketName || 'No market yet'}</span>
      </span>
    </div>
  );

  const statusText = (p) => {
    const rules = selling(p);
    if (!p.isAvailable) return <span className="text-danger">Marked sold out</span>;
    if (!isInStock(p)) return <span className="text-danger">Sold out (none left)</span>;
    if (rules.stockLeft != null) return `${stockText(p, rules.stockLeft)} left`;
    return 'Available';
  };

  const productList = (limit) => (
    <ul className="list-none m-0 p-0 border-t border-brand">
      {(limit ? products.slice(0, limit) : products).map((p) => {
        const outOfStock = p.isAvailable && !isInStock(p);
        return (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 border-b border-line">
            <span className="flex items-center gap-3 flex-[1_1_220px] min-w-0">
              <ProductThumb product={p} size={44} radius={8} />
              <span className="flex flex-col min-w-0">
                <span className="font-semibold truncate">{p.name}</span>
                <span className="text-sm text-muted flex flex-wrap items-center gap-x-1.5">
                  <InlinePrice product={p} onSave={(price) => savePrice(p, price)} />
                  <span aria-hidden="true">·</span>
                  <span>{statusText(p)}</span>
                </span>
              </span>
            </span>
            <span className="flex flex-wrap gap-0.5 ml-auto">
              {outOfStock ? (
                <button type="button" onClick={() => setPanel({ mode: 'edit', product: p })} className="h-10 px-2.5 text-sm text-muted cursor-pointer hover:text-ink">Add stock</button>
              ) : (
                <button type="button" onClick={() => toggleAvailable(p)} className="h-10 px-2.5 text-sm text-muted cursor-pointer hover:text-ink">
                  {p.isAvailable ? 'Mark sold out' : 'Mark available'}
                </button>
              )}
              <button type="button" onClick={() => setPanel({ mode: 'edit', product: p })} className="h-10 px-2.5 text-sm font-semibold text-brand cursor-pointer hover:underline">Edit</button>
              <button type="button" onClick={() => setPanel({ mode: 'duplicate', product: p })} className="h-10 px-2.5 text-sm text-muted cursor-pointer hover:text-ink">Duplicate</button>
              <button type="button" onClick={() => removeProduct(p)} className="h-10 px-2.5 text-sm text-muted cursor-pointer hover:text-danger">Remove</button>
            </span>
          </li>
        );
      })}
      {products.length === 0 && <li className="py-6 text-muted">No products yet. Add your first one to open your stall.</li>}
    </ul>
  );

  const orderList = (list, { showStatus = false } = {}) => (
    <ul className="list-none m-0 p-0 border-t border-brand">
      {list.map((o) => (
        <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-center py-3.5 border-b border-line">
          <span className="flex flex-col gap-0.5">
            <span className="font-semibold">
              <span className="text-muted font-medium tabular">{o.id}</span> · {o.customerName?.split(' ')[0] || 'Customer'} · {money(o.total)}
            </span>
            <span className="text-sm text-ink-2">{itemsLine(o)}</span>
            {showStatus && <span className="text-[13px] text-muted">{o.pickupWindow} · {STATUS_LABEL[o.status]}</span>}
          </span>
          {o.status === 'awaiting_pickup' && (
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => transition(o, 'no_show')} className="h-10 px-2 text-sm text-muted cursor-pointer hover:text-danger">No-show</button>
              <button type="button" onClick={() => transition(o, 'completed')} className="bk-btn-secondary h-10">Mark picked up</button>
            </span>
          )}
        </li>
      ))}
      {list.length === 0 && <li className="py-6 text-muted">No orders here yet.</li>}
    </ul>
  );

  const addButton = (
    <button type="button" disabled={!isApproved} onClick={() => setPanel({ mode: 'new' })} className="bk-btn-primary" title={isApproved ? '' : 'Available once staff approve your stall'}>
      Add product
    </button>
  );

  const restockButton = (
    <button type="button" disabled={!isApproved || restocking || products.length === 0} onClick={restockAll} className="bk-btn-secondary">
      {restocking ? 'Restocking…' : 'Restock for next market day'}
    </button>
  );

  const panelInitial =
    panel?.mode === 'edit'
      ? formFromProduct(panel.product)
      : panel?.mode === 'duplicate'
        ? { ...formFromProduct(panel.product), name: `${panel.product.name} (copy)`, stockLeft: '', imageUrl: null }
        : EMPTY_FORM;

  return (
    <WorkspaceShell tag="vendors" identity={identity} nav={NAV.map((n) => (n.id === 'orders' ? { ...n, badge: pending.length } : n))} active={section} onNav={(id) => { setSection(id); setPanel(null); }}>
      {!isApproved && (
        <p className="m-0 px-4 py-3 rounded-[10px] bg-[#FBF1DC] border border-staff text-sm">
          <strong>Waiting for approval.</strong> Staff check every new stall before shoppers can see it. You can add products once you're approved.
        </p>
      )}

      {panel && (
        <ProductPanel
          key={`${panel.mode}-${panel.product?.id || 'new'}`}
          mode={panel.mode}
          features={features}
          initial={panelInitial}
          onSave={saveProduct}
          onClose={closePanel}
          saving={saving}
        />
      )}

      {section === 'overview' && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="m-0 bk-eyebrow">Next market day</p>
              <h1 className="m-0 font-display font-extrabold text-[44px] tracking-[-0.04em] leading-[1.05]">
                {selectedDay ? selectedDay.split(' — ').pop() : 'No pickups yet'}
              </h1>
            </div>
            {days.length > 0 && (
              <label className="flex items-center gap-2.5 text-sm text-muted">
                Showing
                <select value={selectedDay} onChange={(e) => setDay(e.target.value)} className="bk-select">
                  {days.map((d) => <option key={d}>{d}</option>)}
                </select>
              </label>
            )}
          </div>

          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className={sectionTitle}>Pre-ordered so far</h2>
              <span className="text-[13px] text-muted">How much of each product to bring.</span>
            </div>
            <div className="flex flex-col border-t border-brand">
              {totals.map((t) => (
                <div key={t.id} className="grid grid-cols-[minmax(120px,200px)_minmax(0,1fr)_140px] gap-5 items-center py-4 border-b border-line">
                  <span className="font-semibold">{t.name}</span>
                  <span role="img" aria-label={`${stockText(t, t.qty)} pre-ordered`} className="h-2.5 rounded-[5px] bg-track overflow-hidden block">
                    <span className="block h-full rounded-[5px] bg-brand" style={{ width: t.pct }} />
                  </span>
                  <span className="tabular text-right font-semibold">{stockText(t, t.qty)}</span>
                </div>
              ))}
              {totals.length === 0 && <p className="m-0 py-6 text-muted">No pre-orders for this day yet.</p>}
            </div>
          </section>

          <div className="flex flex-wrap gap-10 items-start">
            <section className="flex-[1_1_380px] min-w-0 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className={sectionTitle}>My products</h2>
                {addButton}
              </div>
              {productList(6)}
              {products.length > 6 && (
                <button type="button" onClick={() => setSection('products')} className="self-start text-sm font-semibold text-brand cursor-pointer hover:underline">All {products.length} products</button>
              )}
            </section>
            <section className="flex-[1_1_380px] min-w-0 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3 min-h-11">
                <h2 className={sectionTitle}>Incoming orders</h2>
                <button type="button" onClick={() => setSection('orders')} className="text-sm font-semibold text-brand cursor-pointer hover:underline">All orders</button>
              </div>
              {orderList(dayOrders)}
            </section>
          </div>
        </>
      )}

      {section === 'products' && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h1 className="m-0 font-display font-extrabold text-[44px] tracking-[-0.04em]">Products</h1>
            <span className="flex flex-wrap gap-2">
              {features && restockButton}
              {addButton}
            </span>
          </div>
          <p className="m-0 text-sm text-muted">Click a price to change it. Stock counts down as shoppers pre-order.</p>
          {productList()}
        </section>
      )}

      {section === 'orders' && (
        <section className="flex flex-col gap-6">
          <h1 className="m-0 font-display font-extrabold text-[44px] tracking-[-0.04em]">Orders</h1>
          <div className="flex flex-col gap-3">
            <h2 className={sectionTitle}>Waiting for pickup</h2>
            {orderList(pending, { showStatus: true })}
          </div>
          <div className="flex flex-col gap-3">
            <h2 className={sectionTitle}>Finished</h2>
            {orderList(vendorOrders.filter((o) => o.status !== 'awaiting_pickup'), { showStatus: true })}
          </div>
        </section>
      )}

      {section === 'profile' && (
        <section className="flex flex-col gap-5 max-w-[560px]">
          <h1 className="m-0 font-display font-extrabold text-[44px] tracking-[-0.04em]">Stall profile</h1>
          <dl className="m-0 grid grid-cols-[160px_1fr] gap-y-3 text-[15px]">
            <dt className="text-muted">Stall name</dt><dd className="m-0 font-semibold">{user.vendorName || '—'}</dd>
            <dt className="text-muted">Market</dt><dd className="m-0">{user.marketName || '—'}</dd>
            <dt className="text-muted">Status</dt><dd className="m-0">{isApproved ? 'Approved' : 'Waiting for staff approval'}</dd>
            <dt className="text-muted">Contact email</dt><dd className="m-0">{user.email}</dd>
          </dl>
          {vendorId && <Link to={`/vendors/${vendorId}`} className="bk-btn-secondary self-start no-underline">View my public stall page</Link>}
        </section>
      )}
    </WorkspaceShell>
  );
}
