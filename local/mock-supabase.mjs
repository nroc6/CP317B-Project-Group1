/**
 * Local stand-in for Supabase, so Basket runs offline with no keys.
 *
 * It answers the same HTTP routes the supabase-js client calls:
 *   /rest/v1/*     database tables (the PostgREST subset Basket uses: select with joins, filters, or(), order, limit,
 *                  insert, upsert, update, delete, single/maybeSingle)
 *   /auth/v1/*     sign up, log in, sessions, password change/reset, and the admin user calls the server makes
 *   /storage/v1/*  product photo uploads and public photo URLs
 *
 * Data lives in local/.data/db.json (created from the seed files on first run). Delete that folder to start fresh.
 * Row rules mirror the real database: public (anon) reads only see the catalogue (markets, approved vendors and
 * their products and reviews), passwords are stored hashed, and deleting rows cascades like the real foreign keys.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(HERE, '.data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const FILES_DIR = path.join(DATA_DIR, 'storage');

export const ANON_KEY = 'local-anon-key';
export const SERVICE_KEY = 'local-service-role-key';
const JWT_SECRET = 'basket-local-jwt-secret';
const TOKEN_TTL = 3600;

const TABLES = ['markets', 'vendors', 'products', 'orders', 'order_items', 'reviews', 'favourites', 'profiles'];
const PUBLIC_TABLES = new Set(['markets', 'vendors', 'products', 'reviews']);

// Primary keys (favourites has a composite one).
const PK = { favourites: ['user_id', 'target_type', 'target_id'] };
const pkOf = (table) => PK[table] || ['id'];

// Foreign keys: table.column → referenced table. Used for joins like `vendors ( name, markets ( name ) )`.
const FKS = [
  ['vendors', 'market_id', 'markets'],
  ['vendors', 'owner_user_id', 'profiles'],
  ['products', 'vendor_id', 'vendors'],
  ['orders', 'vendor_id', 'vendors'],
  ['orders', 'market_id', 'markets'],
  ['orders', 'customer_id', 'profiles'],
  ['order_items', 'order_id', 'orders'],
  ['order_items', 'product_id', 'products'],
  ['reviews', 'vendor_id', 'vendors'],
  ['reviews', 'order_id', 'orders'],
  ['reviews', 'customer_id', 'profiles'],
  ['favourites', 'user_id', 'profiles'],
];

// What happens to child rows when a parent row is deleted (same as the real schema).
const ON_DELETE = {
  'vendors.market_id': 'cascade',
  'vendors.owner_user_id': 'set null',
  'products.vendor_id': 'cascade',
  'orders.vendor_id': 'cascade',
  'orders.market_id': 'cascade',
  'orders.customer_id': 'set null',
  'order_items.order_id': 'cascade',
  'order_items.product_id': 'set null',
  'reviews.vendor_id': 'cascade',
  'reviews.order_id': 'set null',
  'reviews.customer_id': 'set null',
  'favourites.user_id': 'cascade',
};

// Column defaults applied on insert.
const DEFAULTS = {
  vendors: () => ({ is_approved: false, owner_user_id: null }),
  products: () => ({ id: `p-${crypto.randomUUID()}`, is_available: true, sold_by: 'each', image_key: 'produce', image_url: null, weight_step: null, approx_weight: null, weekly_stock: null, stock_left: null, description: '' }),
  orders: () => ({ status: 'awaiting_pickup', customer_note: '' }),
  order_items: () => ({ id: crypto.randomUUID(), sold_by_snapshot: 'each', line_cents_snapshot: null }),
  reviews: () => ({ id: `rev-${crypto.randomUUID()}` }),
  profiles: () => ({ city: null }),
};

// Unique columns (besides the primary key).
const UNIQUE = { reviews: [['order_id']], profiles: [['email']] };

// ---------------------------------------------------------------------------
// Storage of the whole database in one JSON file
// ---------------------------------------------------------------------------

let db;

function load() {
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    for (const t of TABLES) db[t] ||= [];
    db.auth ||= { users: [], refresh: {} };
    db.buckets ||= [];
    return false;
  }
  db = seed();
  save();
  return true;
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(DB_FILE + '.tmp', DB_FILE);
  }, 50);
}

// Builds a fresh database from seed-catalog.json plus the demo and staff accounts.
function seed() {
  const catalog = JSON.parse(fs.readFileSync(path.join(HERE, 'seed-catalog.json'), 'utf8'));
  const fresh = { auth: { users: [], refresh: {} }, buckets: [] };
  for (const t of TABLES) fresh[t] = catalog[t] ? structuredClone(catalog[t]) : [];
  db = fresh;

  const password = process.env.DEMO_ACCOUNT_PASSWORD || 'demo1234';
  const customer = createAuthUser('customer@basket.ca', password, { first_name: 'Claire', last_name: 'Dubois', role: 'customer' });
  const vendor = createAuthUser('vendor@basket.ca', password, { first_name: 'Eli & Sarah', last_name: 'Martin', role: 'vendor', skip_auto_vendor: 'true' });
  const staff = createAuthUser('staff@basket.ca', password, { first_name: 'Market', last_name: 'Staff', role: 'customer' });
  const pending = createAuthUser('newvendor@basket.ca', password, { first_name: 'Priya', last_name: 'Shah', role: 'vendor', skip_auto_vendor: 'true' });

  upsertProfile({ id: customer.id, email: customer.email, first_name: 'Claire', last_name: 'Dubois', role: 'customer', city: 'Kitchener' });
  upsertProfile({ id: vendor.id, email: vendor.email, first_name: 'Eli & Sarah', last_name: 'Martin', role: 'vendor', city: 'Woolwich' });
  upsertProfile({ id: staff.id, email: staff.email, first_name: 'Market', last_name: 'Staff', role: 'admin', city: 'Waterloo' });
  upsertProfile({ id: pending.id, email: pending.email, first_name: 'Priya', last_name: 'Shah', role: 'vendor', city: 'Guelph' });

  const harvest = fresh.vendors.find((v) => v.id === 'v-harvest-table');
  if (harvest) harvest.owner_user_id = vendor.id;

  // A stall waiting for staff approval, so the Admin Panel has something to approve.
  fresh.vendors.push({
    id: 'v-shah-family-greens', owner_user_id: pending.id, market_id: 'st-jacobs', name: 'Shah Family Greens', city: 'Guelph',
    category: 'Produce', short_description: 'Microgreens, sprouts and baby salad mixes grown indoors year-round.',
    full_description: 'A small indoor farm in Guelph growing microgreens and salad mixes under LED lights, harvested the morning of market day.',
    stall_location: 'Indoor Market Building, Row D', pickup_instructions: 'Ask for your order at the green cooler.',
    image_key: 'produce', banner_image_key: 'produce', is_approved: false, created_at: new Date().toISOString(),
  });

  for (const o of fresh.orders) if (o.customer_email === customer.email) o.customer_id = customer.id;
  for (const r of fresh.reviews) if (r.order_id && fresh.orders.some((o) => o.id === r.order_id && o.customer_id === customer.id)) r.customer_id = customer.id;
  fresh.favourites.push(
    { user_id: customer.id, target_type: 'market', target_id: 'st-jacobs', created_at: new Date().toISOString() },
    { user_id: customer.id, target_type: 'vendor', target_id: 'v-harvest-table', created_at: new Date().toISOString() }
  );
  fresh.buckets.push({ id: 'product-images', name: 'product-images', public: true });
  return fresh;
}

function upsertProfile(p) {
  const existing = db.profiles.find((r) => r.id === p.id);
  if (existing) Object.assign(existing, p);
  else db.profiles.push({ city: null, created_at: new Date().toISOString(), ...p });
}

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function checkPassword(password, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(password), salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

function createAuthUser(email, password, metadata = {}) {
  const now = new Date().toISOString();
  const user = {
    id: crypto.randomUUID(),
    email: String(email).trim().toLowerCase(),
    password_hash: hashPassword(password),
    user_metadata: metadata,
    created_at: now,
    updated_at: now,
  };
  db.auth.users.push(user);
  return user;
}

// The trigger the real database runs on signup: create the profile, and a pending stall for new vendors.
function handleNewUser(user) {
  const meta = user.user_metadata || {};
  const role = meta.role === 'vendor' ? 'vendor' : 'customer';
  upsertProfile({ id: user.id, email: user.email, first_name: meta.first_name || '', last_name: meta.last_name || '', role });
  if (role === 'vendor' && meta.skip_auto_vendor !== 'true') {
    db.vendors.push({
      id: `v-${crypto.randomUUID().slice(0, 8)}`, owner_user_id: user.id, market_id: db.markets[0]?.id || null,
      name: meta.vendor_name || `${meta.first_name || 'New'}'s Farm Stand`, city: '', category: 'Produce',
      short_description: 'New stall awaiting approval.', full_description: '', stall_location: 'To be assigned',
      pickup_instructions: 'Ask for your order at the stall.', image_key: 'produce', banner_image_key: 'produce',
      is_approved: false, created_at: new Date().toISOString(),
    });
  }
}

function publicUser(u) {
  return {
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    email_confirmed_at: u.created_at,
    confirmed_at: u.created_at,
    last_sign_in_at: u.last_sign_in_at || null,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: u.user_metadata || {},
    identities: [],
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function signJwt(payload) {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

function verifyJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  if (sig !== parts[2]) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (payload.exp && payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

function issueSession(user) {
  const now = Math.floor(Date.now() / 1000);
  user.last_sign_in_at = new Date().toISOString();
  const access_token = signJwt({
    sub: user.id, aud: 'authenticated', role: 'authenticated', email: user.email,
    user_metadata: user.user_metadata || {}, iat: now, exp: now + TOKEN_TTL, session_id: crypto.randomUUID(),
  });
  const refresh_token = crypto.randomBytes(24).toString('hex');
  db.auth.refresh[refresh_token] = user.id;
  save();
  return { access_token, token_type: 'bearer', expires_in: TOKEN_TTL, expires_at: now + TOKEN_TTL, refresh_token, user: publicUser(user) };
}

// The signed-in user behind a Bearer token, or null (also null once the account is deleted).
function userFromToken(token) {
  const claims = verifyJwt(token);
  if (!claims || claims.role !== 'authenticated') return null;
  return db.auth.users.find((u) => u.id === claims.sub) || null;
}

function deleteAuthUser(id) {
  db.auth.users = db.auth.users.filter((u) => u.id !== id);
  for (const [tok, uid] of Object.entries(db.auth.refresh)) if (uid === id) delete db.auth.refresh[tok];
  deleteRows('profiles', db.profiles.filter((p) => p.id === id));
}

// ---------------------------------------------------------------------------
// Rows: delete with cascades, unique checks
// ---------------------------------------------------------------------------

function deleteRows(table, rows) {
  if (!rows.length) return;
  const gone = new Set(rows);
  db[table] = db[table].filter((r) => !gone.has(r));
  const ids = new Set(rows.map((r) => r.id));
  for (const [child, col, parent] of FKS) {
    if (parent !== table) continue;
    const rule = ON_DELETE[`${child}.${col}`];
    const affected = db[child].filter((r) => r[col] != null && ids.has(r[col]));
    if (rule === 'cascade') deleteRows(child, affected);
    else for (const r of affected) r[col] = null;
  }
}

function pgError(status, code, message, details = null) {
  const err = new Error(message);
  err.status = status;
  err.body = { code, message, details, hint: null };
  return err;
}

function checkUnique(table, row, ignore = null) {
  const keys = [pkOf(table), ...(UNIQUE[table] || [])];
  for (const cols of keys) {
    if (cols.some((c) => row[c] == null)) continue;
    const clash = db[table].find((r) => r !== ignore && cols.every((c) => r[c] === row[c]));
    if (clash) throw pgError(409, '23505', `duplicate key value violates unique constraint "${table}_${cols.join('_')}_key"`);
  }
}

// ---------------------------------------------------------------------------
// PostgREST query parsing
// ---------------------------------------------------------------------------

// Parses `*, vendors(name, markets(name)), order_items(*)` into a tree.
function parseSelect(text) {
  const src = String(text || '*').replace(/\s+/g, '');
  let i = 0;
  function list() {
    const items = [];
    while (i < src.length && src[i] !== ')') {
      let name = '';
      while (i < src.length && !',()'.includes(src[i])) name += src[i++];
      let alias = null;
      if (name.includes(':')) [alias, name] = name.split(':');
      name = name.replace(/!inner$/, '').split('!')[0];
      if (src[i] === '(') {
        i++;
        const children = list();
        i++; // )
        items.push({ embed: name, alias: alias || name, children });
      } else if (name) {
        items.push({ column: name, alias: alias || name });
      }
      if (src[i] === ',') i++;
    }
    return items;
  }
  return list();
}

// Splits on commas that aren't inside parentheses or quotes.
function splitTop(text) {
  const out = [];
  let depth = 0, quote = false, cur = '';
  for (const ch of text) {
    if (ch === '"') quote = !quote;
    if (!quote && ch === '(') depth++;
    if (!quote && ch === ')') depth--;
    if (ch === ',' && depth === 0 && !quote) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const unquote = (v) => (v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\"/g, '"') : v);

function likeToRegex(pattern, caseInsensitive) {
  const esc = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${esc}$`, caseInsensitive ? 'is' : 's');
}

function compare(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const na = Number(a), nb = Number(b);
  if (typeof a !== 'boolean' && a !== '' && b !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return String(a).localeCompare(String(b));
}

// Builds a predicate from "op.value" (e.g. eq.5, in.(a,b), is.null, ilike.*honey*, not.eq.3).
function condition(column, expr) {
  let negate = false;
  if (expr.startsWith('not.')) {
    negate = true;
    expr = expr.slice(4);
  }
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot);
  const raw = expr.slice(dot + 1);
  let test;
  const val = unquote(raw);
  switch (op) {
    case 'eq': test = (v) => v != null && String(v) === val; break;
    case 'neq': test = (v) => v != null && String(v) !== val; break;
    case 'gt': test = (v) => v != null && compare(v, val) > 0; break;
    case 'gte': test = (v) => v != null && compare(v, val) >= 0; break;
    case 'lt': test = (v) => v != null && compare(v, val) < 0; break;
    case 'lte': test = (v) => v != null && compare(v, val) <= 0; break;
    case 'like': case 'ilike': {
      const re = likeToRegex(val, op === 'ilike');
      test = (v) => v != null && re.test(String(v));
      break;
    }
    case 'in': {
      const items = new Set(splitTop(raw.replace(/^\(|\)$/g, '')).map(unquote));
      test = (v) => v != null && items.has(String(v));
      break;
    }
    case 'is': {
      test = (v) => (val === 'null' ? v == null : val === 'true' ? v === true : val === 'false' ? v === false : false);
      break;
    }
    default:
      throw pgError(400, 'PGRST100', `unsupported operator "${op}" in local mock`);
  }
  return (row) => {
    const result = test(row[column]);
    return negate ? !result : result;
  };
}

// Parses or=(a.eq.1,b.ilike.*x*) / and=(...) into a predicate.
function logical(kind, inner) {
  const parts = splitTop(inner.replace(/^\(|\)$/g, '')).map((part) => {
    const m = part.match(/^(not\.)?(or|and)(\(.*\))$/);
    if (m) {
      const p = logical(m[2], m[3]);
      return m[1] ? (r) => !p(r) : p;
    }
    const dot = part.indexOf('.');
    return condition(part.slice(0, dot), part.slice(dot + 1));
  });
  return kind === 'or' ? (r) => parts.some((p) => p(r)) : (r) => parts.every((p) => p(r));
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function parseFilters(params) {
  const preds = [];
  for (const [key, value] of params) {
    if (RESERVED.has(key)) continue;
    if (key === 'or' || key === 'and') preds.push(logical(key, value));
    else if (key === 'not.or' || key === 'not.and') {
      const p = logical(key.slice(4), value);
      preds.push((r) => !p(r));
    } else if (!key.includes('.')) preds.push(condition(key, value));
  }
  return (row) => preds.every((p) => p(row));
}

// ---------------------------------------------------------------------------
// Row visibility (row level security for the public key)
// ---------------------------------------------------------------------------

function visibleRows(table, role) {
  const rows = db[table];
  if (role === 'service') return rows;
  if (!PUBLIC_TABLES.has(table)) return [];
  const approved = new Set(db.vendors.filter((v) => v.is_approved).map((v) => v.id));
  if (table === 'vendors') return rows.filter((r) => r.is_approved);
  if (table === 'products' || table === 'reviews') return rows.filter((r) => approved.has(r.vendor_id));
  return rows;
}

// ---------------------------------------------------------------------------
// Shaping rows for output (columns + embedded joins)
// ---------------------------------------------------------------------------

function knownColumns(table) {
  const cols = new Set();
  for (const r of db[table]) for (const k of Object.keys(r)) cols.add(k);
  return cols;
}

function shape(table, row, items, role) {
  const out = {};
  for (const item of items) {
    if (item.column === '*') Object.assign(out, structuredClone(row));
    else if (item.column) {
      if (!(item.column in row) && db[table].length && !knownColumns(table).has(item.column)) {
        throw pgError(400, '42703', `column ${table}.${item.column} does not exist`);
      }
      out[item.alias] = row[item.column] ?? null;
    }
  }
  for (const item of items) {
    if (!item.embed) continue;
    const target = item.embed;
    // Many-to-one: this table has a foreign key to the target.
    const parentFk = FKS.find(([child, , parent]) => child === table && parent === target);
    if (parentFk) {
      const parent = visibleRows(target, role).find((r) => r.id === row[parentFk[1]]);
      out[item.alias] = parent ? shape(target, parent, item.children, role) : null;
      continue;
    }
    // One-to-many: the target has a foreign key to this table.
    const childFk = FKS.find(([child, , parent]) => child === target && parent === table);
    if (childFk) {
      out[item.alias] = visibleRows(target, role)
        .filter((r) => r[childFk[1]] === row.id)
        .map((r) => shape(target, r, item.children, role));
      continue;
    }
    throw pgError(400, 'PGRST200', `Could not find a relationship between '${table}' and '${target}'`);
  }
  return out;
}

function applyOrder(rows, order) {
  if (!order) return rows;
  const keys = order.split(',').map((part) => {
    const [col, dir = 'asc', nulls] = part.split('.');
    return { col, desc: dir === 'desc', nullsFirst: nulls === 'nullsfirst' };
  });
  return [...rows].sort((a, b) => {
    for (const k of keys) {
      const av = a[k.col], bv = b[k.col];
      if (av == null || bv == null) {
        if (av == null && bv == null) continue;
        const nullFirst = k.nullsFirst ?? k.desc;
        return (av == null ? -1 : 1) * (nullFirst ? 1 : -1);
      }
      const c = compare(av, bv);
      if (c !== 0) return k.desc ? -c : c;
    }
    return 0;
  });
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

function send(res, status, body, headers = {}) {
  const payload = body === undefined ? '' : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(),
    ...headers,
  });
  res.end(payload);
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range, X-Supabase-Api-Version',
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 10 * 1024 * 1024) {
        reject(pgError(413, 'PGRST413', 'Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const jsonOf = (buf) => {
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw pgError(400, 'PGRST102', 'Invalid JSON body');
  }
};

function roleOf(req) {
  const key = req.headers.apikey || '';
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (key === SERVICE_KEY || bearer === SERVICE_KEY) return 'service';
  return 'anon';
}

// ---------------------------------------------------------------------------
// /rest/v1
// ---------------------------------------------------------------------------

async function handleRest(req, res, url) {
  const table = url.pathname.replace(/^\/rest\/v1\//, '').split('/')[0];
  if (table.startsWith('rpc')) throw pgError(404, 'PGRST202', 'No RPC functions in the local mock');
  if (!TABLES.includes(table)) throw pgError(404, '42P01', `relation "public.${table}" does not exist`);

  const role = roleOf(req);
  const params = url.searchParams;
  const prefer = String(req.headers.prefer || '');
  const accept = String(req.headers.accept || '');
  const wantsObject = accept.includes('application/vnd.pgrst.object+json');
  const returnRows = prefer.includes('return=representation') || req.method === 'GET' || req.method === 'HEAD';
  const selectItems = parseSelect(params.get('select') || '*');
  const filter = parseFilters(params);

  if (req.method !== 'GET' && req.method !== 'HEAD' && role !== 'service') {
    throw pgError(401, '42501', `permission denied for table ${table}`);
  }

  let affected = [];
  if (req.method === 'GET' || req.method === 'HEAD') {
    affected = applyOrder(visibleRows(table, role).filter(filter), params.get('order'));
    const offset = Number(params.get('offset') || 0);
    const limit = params.get('limit');
    affected = affected.slice(offset, limit != null ? offset + Number(limit) : undefined);
  } else if (req.method === 'POST') {
    const body = jsonOf(await readBody(req));
    const rows = Array.isArray(body) ? body : [body];
    const upsert = prefer.includes('resolution=merge-duplicates');
    const ignoreDupes = prefer.includes('resolution=ignore-duplicates');
    const conflictCols = (params.get('on_conflict') || pkOf(table).join(',')).split(',');
    for (const input of rows) {
      const clash = upsert || ignoreDupes ? db[table].find((r) => conflictCols.every((c) => input[c] != null && r[c] === input[c])) : null;
      if (clash) {
        if (upsert) {
          checkUnique(table, { ...clash, ...input }, clash);
          Object.assign(clash, input);
          affected.push(clash);
        }
        continue;
      }
      const row = { ...(DEFAULTS[table]?.() || {}), created_at: new Date().toISOString(), ...input };
      checkUnique(table, row);
      db[table].push(row);
      affected.push(row);
    }
    save();
  } else if (req.method === 'PATCH') {
    const patch = jsonOf(await readBody(req));
    affected = db[table].filter(filter);
    for (const row of affected) {
      checkUnique(table, { ...row, ...patch }, row);
      Object.assign(row, patch);
    }
    save();
  } else if (req.method === 'DELETE') {
    affected = db[table].filter(filter);
    const snapshot = affected.map((r) => structuredClone(r));
    deleteRows(table, affected);
    affected = snapshot;
    save();
  } else {
    throw pgError(405, 'PGRST000', 'Method not allowed');
  }

  const status = req.method === 'POST' ? 201 : 200;
  if (!returnRows) return send(res, req.method === 'POST' ? 201 : 204, undefined);

  const shaped = affected.map((row) => shape(table, row, selectItems, role));
  const range = `0-${Math.max(0, shaped.length - 1)}/${prefer.includes('count=') ? shaped.length : '*'}`;
  if (wantsObject) {
    if (shaped.length !== 1) {
      throw pgError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${shaped.length} rows`);
    }
    return send(res, status, shaped[0], { 'Content-Range': range });
  }
  return send(res, status, shaped, { 'Content-Range': range });
}

// ---------------------------------------------------------------------------
// /auth/v1
// ---------------------------------------------------------------------------

function authError(status, code, msg) {
  const err = new Error(msg);
  err.status = status;
  err.body = { code: status, error_code: code, msg, error: code, error_description: msg };
  return err;
}

const SITE = () => (process.env.APP_URL_LOCAL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');

async function handleAuth(req, res, url) {
  const route = url.pathname.replace(/^\/auth\/v1/, '');
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const isService = roleOf(req) === 'service';
  const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? jsonOf(await readBody(req)) : {};
  const extra = { 'X-Supabase-Api-Version': '2024-01-01' };

  if (route === '/settings') return send(res, 200, { external: { email: true }, disable_signup: false, mailer_autoconfirm: true }, extra);
  if (route === '/health') return send(res, 200, { name: 'GoTrue (local mock)' }, extra);

  if (route === '/token' && req.method === 'POST') {
    const grant = url.searchParams.get('grant_type');
    if (grant === 'password') {
      const email = String(body.email || '').trim().toLowerCase();
      const user = db.auth.users.find((u) => u.email === email);
      if (!user || !checkPassword(body.password, user.password_hash)) {
        throw authError(400, 'invalid_credentials', 'Invalid login credentials');
      }
      return send(res, 200, issueSession(user), extra);
    }
    if (grant === 'refresh_token') {
      const uid = db.auth.refresh[body.refresh_token];
      const user = uid && db.auth.users.find((u) => u.id === uid);
      if (!user) throw authError(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
      delete db.auth.refresh[body.refresh_token];
      return send(res, 200, issueSession(user), extra);
    }
    throw authError(400, 'validation_failed', 'Unsupported grant type');
  }

  if (route === '/signup' && req.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw authError(400, 'validation_failed', 'Unable to validate email address: invalid format');
    if (String(body.password || '').length < 6) throw authError(422, 'weak_password', 'Password should be at least 6 characters.');
    if (db.auth.users.some((u) => u.email === email)) throw authError(422, 'user_already_exists', 'User already registered');
    const user = createAuthUser(email, body.password, body.data || {});
    handleNewUser(user);
    return send(res, 200, issueSession(user), extra);
  }

  if (route === '/user') {
    const user = userFromToken(bearer);
    if (!user) throw authError(401, 'bad_jwt', 'invalid JWT: unable to parse or verify signature, token is expired or the user no longer exists');
    if (req.method === 'PUT') {
      if (body.password != null) {
        if (String(body.password).length < 6) throw authError(422, 'weak_password', 'Password should be at least 6 characters.');
        user.password_hash = hashPassword(body.password);
      }
      if (body.data) user.user_metadata = { ...user.user_metadata, ...body.data };
      user.updated_at = new Date().toISOString();
      save();
    }
    return send(res, 200, publicUser(user), extra);
  }

  if (route === '/logout' && req.method === 'POST') {
    const user = userFromToken(bearer);
    if (user && url.searchParams.get('scope') !== 'local') {
      for (const [tok, uid] of Object.entries(db.auth.refresh)) if (uid === user.id) delete db.auth.refresh[tok];
      save();
    }
    return send(res, 204, undefined, extra);
  }

  // No email locally: print the reset link in the terminal instead.
  if (route === '/recover' && req.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = db.auth.users.find((u) => u.email === email);
    if (user) {
      const s = issueSession(user);
      const redirect = url.searchParams.get('redirect_to') || body.redirect_to || `${SITE()}/reset-password`;
      const link = `${redirect}#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=${s.expires_in}&refresh_token=${s.refresh_token}&token_type=bearer&type=recovery`;
      console.log(`\n[local email] Password reset link for ${email}:\n${link}\n`);
    }
    return send(res, 200, {}, extra);
  }

  // Admin routes (service key only).
  if (route.startsWith('/admin/users')) {
    if (!isService) throw authError(403, 'not_admin', 'User not allowed');
    const id = route.split('/')[3];
    if (req.method === 'POST' && !id) {
      const email = String(body.email || '').trim().toLowerCase();
      if (db.auth.users.some((u) => u.email === email)) throw authError(422, 'email_exists', 'A user with this email address has already been registered');
      const user = createAuthUser(email, body.password || crypto.randomUUID(), body.user_metadata || {});
      handleNewUser(user);
      save();
      return send(res, 200, publicUser(user), extra);
    }
    if (req.method === 'GET' && !id) {
      const page = Number(url.searchParams.get('page') || 1);
      const per = Number(url.searchParams.get('per_page') || 50);
      const users = db.auth.users.slice((page - 1) * per, page * per).map(publicUser);
      return send(res, 200, { users, aud: 'authenticated' }, { ...extra, 'X-Total-Count': String(db.auth.users.length) });
    }
    const user = db.auth.users.find((u) => u.id === id);
    if (!user) throw authError(404, 'user_not_found', 'User not found');
    if (req.method === 'GET') return send(res, 200, publicUser(user), extra);
    if (req.method === 'DELETE') {
      deleteAuthUser(id);
      save();
      return send(res, 200, publicUser(user), extra);
    }
    if (req.method === 'PUT') {
      if (body.password) user.password_hash = hashPassword(body.password);
      if (body.user_metadata) user.user_metadata = { ...user.user_metadata, ...body.user_metadata };
      save();
      return send(res, 200, publicUser(user), extra);
    }
  }

  // getClaims looks for signing keys; an empty set makes it ask /user instead.
  if (route === '/.well-known/jwks.json') return send(res, 200, { keys: [] }, extra);

  throw authError(404, 'not_found', `Auth route ${req.method} ${route} is not in the local mock`);
}

// ---------------------------------------------------------------------------
// /storage/v1
// ---------------------------------------------------------------------------

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function safePath(bucket, objectPath) {
  const full = path.resolve(FILES_DIR, bucket, objectPath);
  if (!full.startsWith(path.resolve(FILES_DIR, bucket) + path.sep)) throw pgError(400, 'InvalidKey', 'Invalid object path');
  return full;
}

async function handleStorage(req, res, url) {
  const route = decodeURIComponent(url.pathname.replace(/^\/storage\/v1/, ''));
  const isService = roleOf(req) === 'service';

  const pub = route.match(/^\/object\/public\/([^/]+)\/(.+)$/);
  if (pub && (req.method === 'GET' || req.method === 'HEAD')) {
    const file = safePath(pub[1], pub[2]);
    if (!fs.existsSync(file)) return send(res, 404, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    const ctype = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return send(res, 200, req.method === 'HEAD' ? '' : fs.readFileSync(file), { 'Content-Type': ctype, 'Cache-Control': 'public, max-age=3600' });
  }

  if (!isService) return send(res, 403, { statusCode: '403', error: 'Unauthorized', message: 'Service key required in the local mock' });

  if (route === '/bucket' && req.method === 'POST') {
    const body = jsonOf(await readBody(req));
    if (db.buckets.some((b) => b.id === (body.id || body.name))) {
      return send(res, 409, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
    }
    db.buckets.push({ id: body.id || body.name, name: body.name || body.id, public: Boolean(body.public) });
    save();
    return send(res, 200, { name: body.name || body.id });
  }

  const obj = route.match(/^\/object\/([^/]+)\/(.+)$/);
  if (obj && (req.method === 'POST' || req.method === 'PUT')) {
    const bytes = await readBody(req);
    const file = safePath(obj[1], obj[2]);
    if (fs.existsSync(file) && req.method === 'POST' && req.headers['x-upsert'] !== 'true') {
      return send(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    return send(res, 200, { Key: `${obj[1]}/${obj[2]}`, Id: crypto.randomUUID() });
  }

  const del = route.match(/^\/object\/([^/]+)$/);
  if (del && req.method === 'DELETE') {
    const body = jsonOf(await readBody(req));
    const removed = [];
    for (const p of body.prefixes || []) {
      const file = safePath(del[1], p);
      if (fs.existsSync(file)) {
        fs.rmSync(file);
        removed.push({ name: p });
      }
    }
    return send(res, 200, removed);
  }

  return send(res, 404, { statusCode: '404', error: 'not_found', message: `Storage route ${req.method} ${route} is not in the local mock` });
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

export function startMockSupabase(port = 54321) {
  const fresh = load();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    try {
      if (req.method === 'OPTIONS') return send(res, 204, undefined);
      if (url.pathname.startsWith('/rest/v1')) return await handleRest(req, res, url);
      if (url.pathname.startsWith('/auth/v1')) return await handleAuth(req, res, url);
      if (url.pathname.startsWith('/storage/v1')) return await handleStorage(req, res, url);
      return send(res, 200, { ok: true, service: 'Basket local Supabase mock' });
    } catch (err) {
      if (err.status) return send(res, err.status, err.body);
      console.error('[local-supabase]', req.method, req.url, err);
      return send(res, 500, { code: 'XX000', message: 'Local mock error', details: String(err?.message || err) });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, fresh, url: `http://127.0.0.1:${port}` }));
  });
}

// Run on its own: `node local/mock-supabase.mjs`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.MOCK_SUPABASE_PORT || 54321);
  startMockSupabase(port).then(({ url, fresh }) => {
    console.log(`Local Supabase mock on ${url}${fresh ? ' (new database created from seed)' : ''}`);
  });
}
