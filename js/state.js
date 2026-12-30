// shopping-list — state module.
// Owns the item array and localStorage persistence. No DOM here — that boundary
// is what makes a future sync backend a storage swap rather than a rewrite.
//
// Item shape: { id: string, text: string, column: 'list'|'cart', order: number }

const STORAGE_KEY = 'shopping-list';
const ONBOARDING_KEY = 'shopping-list-onboarding-dismissed';

let items = [];
let lastCheckout = null; // stash for one-level undo after Checkout
let lastCheckoutAt = null; // when that stash was made (ms), so it can expire
let lastRemoved = []; // [{ item, index }] for undoing × or Clear all — deliberately never saved

const CHECKOUT_UNDO_MS = 30 * 60 * 1000;

function _save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ items, lastCheckout, lastCheckoutAt }));
}

function _load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    items = Array.isArray(saved.items) ? saved.items : [];
    lastCheckout = saved.lastCheckout ?? null;
    lastCheckoutAt = saved.lastCheckoutAt ?? null;
    // Stashes saved before v9 have no timestamp: start their 30 minutes now.
    if (lastCheckout && !lastCheckoutAt) {
      lastCheckoutAt = Date.now();
      _save();
    }
  } catch {
    items = [];
    lastCheckout = null;
    lastCheckoutAt = null;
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

// Deletes the checkout stash once it's too old to undo. Returns how many ms it
// has left, or 0 if there is nothing to undo.
export function expireLastCheckout() {
  if (!hasLastCheckout()) return 0;
  const msLeft = lastCheckoutAt + CHECKOUT_UNDO_MS - Date.now();
  if (msLeft > 0) return msLeft;
  lastCheckout = null;
  lastCheckoutAt = null;
  _save();
  return 0;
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

// Takes the given items out of the list, remembering them and their positions
// (latest removal only) for restoreRemoved().
function _removeFromList(ids) {
  lastRemoved = getItems('list')
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => ids.includes(item.id));
  items = items.filter(i => !ids.includes(i.id));
  _save();
}

export function removeItem(id) {
  _removeFromList([id]);
}

// Puts whatever was last removed back at its old position in the list.
export function restoreRemoved() {
  if (lastRemoved.length === 0) return;
  // Renumber the column: other items may have been added or dragged since.
  const orderedIds = getItems('list').map(i => i.id);
  lastRemoved.forEach(({ item, index }) => { // top to bottom, so each index is right
    orderedIds.splice(index, 0, item.id);
    items.push(item);
  });
  lastRemoved = [];
  reorderItems('list', orderedIds);
}

export function forgetRemoved() {
  lastRemoved = [];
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
  lastCheckoutAt = Date.now();
  items = items.filter(i => i.column !== 'cart');
  _save();
  return true;
}

// Restores the last stash back into the cart. Returns false if nothing to restore.
export function undoCheckout() {
  if (!expireLastCheckout()) return false;
  const base = _maxOrder('cart');
  lastCheckout.forEach((item, i) => {
    item.order = base + 1 + i;
    items.push(item);
  });
  lastCheckout = null;
  lastCheckoutAt = null;
  _save();
  return true;
}

// Clears all Shopping List items. Undoable with restoreRemoved().
export function clearList() {
  _removeFromList(getItems('list').map(i => i.id));
}

export function hasSeenOnboarding() {
  return localStorage.getItem(ONBOARDING_KEY) === 'true';
}

export function dismissOnboarding() {
  localStorage.setItem(ONBOARDING_KEY, 'true');
}

_load();
