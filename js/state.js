// shopping-list — state module.
// Owns the item array and localStorage persistence. No DOM here — that boundary
// is what makes a future sync backend a storage swap rather than a rewrite.
//
// Item shape: { id: string, text: string, column: 'list'|'cart', order: number }

const STORAGE_KEY = 'shopping-list';
const ONBOARDING_KEY = 'shopping-list-onboarding-dismissed';

let items = [];
let lastCheckout = null; // stash for one-level undo after Checkout

function _save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ items, lastCheckout }));
}

function _load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    items = Array.isArray(saved.items) ? saved.items : [];
    lastCheckout = saved.lastCheckout ?? null;
  } catch {
    items = [];
    lastCheckout = null;
  }
}

// crypto.randomUUID only exists in secure contexts (https / localhost). Fall
// back to a timestamp+random id so opening the app over plain-http LAN during
// testing doesn't throw on the first add.
function _newId() {
  return crypto.randomUUID?.() ??
    `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function _maxOrder(column) {
  const col = items.filter(i => i.column === column);
  return col.length ? Math.max(...col.map(i => i.order)) : -1;
}

export function getItems(column) {
  return items
    .filter(i => i.column === column)
    .sort((a, b) => a.order - b.order);
}

export function hasLastCheckout() {
  return Array.isArray(lastCheckout) && lastCheckout.length > 0;
}

export function addItem(text) {
  items.push({
    id: _newId(),
    text: text.trim(),
    column: 'list',
    order: _maxOrder('list') + 1,
  });
  _save();
}

export function removeItem(id) {
  items = items.filter(i => i.id !== id);
  _save();
}

// Moves an item to the opposite column, appending it at the end.
export function moveItem(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  const dest = item.column === 'list' ? 'cart' : 'list';
  item.column = dest;
  item.order = _maxOrder(dest) + 1;
  _save();
}

// Called after a drag — orderedIds is the full ID array for that column in new order.
// Also updates the column field, so cross-column drags are handled here too.
export function reorderItems(column, orderedIds) {
  orderedIds.forEach((id, index) => {
    const item = items.find(i => i.id === id);
    if (item) {
      item.column = column;
      item.order = index;
    }
  });
  _save();
}

// Clears the cart and stashes items for one-level undo. Returns false if cart empty.
export function checkoutCart() {
  const cartItems = getItems('cart');
  if (cartItems.length === 0) return false;
  lastCheckout = cartItems; // already sorted by order
  items = items.filter(i => i.column !== 'cart');
  _save();
  return true;
}

// Restores the last stash back into the cart. Returns false if nothing to restore.
export function undoCheckout() {
  if (!hasLastCheckout()) return false;
  const base = _maxOrder('cart');
  lastCheckout.forEach((item, i) => {
    item.order = base + 1 + i;
    items.push(item);
  });
  lastCheckout = null;
  _save();
  return true;
}

// Clears all Shopping List items permanently (no undo).
export function clearList() {
  items = items.filter(i => i.column !== 'list');
  _save();
}

export function hasSeenOnboarding() {
  return localStorage.getItem(ONBOARDING_KEY) === 'true';
}

export function dismissOnboarding() {
  localStorage.setItem(ONBOARDING_KEY, 'true');
}

_load();
