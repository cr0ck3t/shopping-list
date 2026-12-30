// shopping-list — state module.
// Owns the lists and localStorage persistence. No DOM here — that boundary
// is what makes a future sync backend a storage swap rather than a rewrite.
//
// List shape: {
//   id, name,
//   items: [{ id: string, text: string, column: 'list'|'cart', order: number }],
//   lastCheckout: items stashed for one-level undo after Checkout, or null,
//   lastCheckoutAt: when that stash was made (ms), so it can expire,
//   locations: [{ lat, lng }]  — one per branch of the store
// }
// Item functions all act on the active list.

import { isNear, metresBetween, STORE_RADIUS_M } from './location.js';

const STORAGE_KEY = 'shopping-list-stores';
// v9 and earlier kept a single list here. Read once to migrate, then left alone
// so that going back to an older version still finds its data.
const OLD_STORAGE_KEY = 'shopping-list';
const ONBOARDING_KEY = 'shopping-list-onboarding-dismissed';

const CHECKOUT_UNDO_MS = 30 * 60 * 1000;
const ASK_AGAIN_MS = 2 * 60 * 60 * 1000;

let lists = [];
let activeListId = null;
let lastLocationAnswer = null; // { listIds, at } — which stores we last asked about
let undoLastRemoval = null; // puts back the last ×, Clear all or deleted list — never saved

function _save() {
  localStorage.setItem(STORAGE_KEY,
    JSON.stringify({ lists, activeListId, lastLocationAnswer }));
}

function _readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

// Builds a complete list from whatever fields we have.
function _makeList({ id, name, items, lastCheckout, lastCheckoutAt, locations }) {
  return {
    id: id ?? _newId(),
    name: name || 'Shopping List',
    items: Array.isArray(items) ? items : [],
    lastCheckout: lastCheckout ?? null,
    // Stashes saved before v9 have no timestamp: start their 30 minutes now.
    lastCheckoutAt: lastCheckout ? (lastCheckoutAt ?? Date.now()) : null,
    locations: Array.isArray(locations) ? locations : [],
  };
}

function _load() {
  const saved = _readStorage(STORAGE_KEY);
  if (Array.isArray(saved.lists) && saved.lists.length > 0) {
    lists = saved.lists.map(_makeList);
    lastLocationAnswer = saved.lastLocationAnswer ?? null;
  } else {
    const { items, lastCheckout, lastCheckoutAt } = _readStorage(OLD_STORAGE_KEY);
    lists = [_makeList({ items, lastCheckout, lastCheckoutAt })];
  }
  activeListId = lists.some(l => l.id === saved.activeListId)
    ? saved.activeListId
    : lists[0].id;
  _save();
}

// crypto.randomUUID only exists in secure contexts (https / localhost). Fall
// back to a timestamp+random id so opening the app over plain-http LAN during
// testing doesn't throw on the first add.
function _newId() {
  return crypto.randomUUID?.() ??
    `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ── Lists ─────────────────────────────────────────────────────────────

export function getLists() {
  return lists;
}

export function getActiveList() {
  return lists.find(l => l.id === activeListId);
}

export function switchList(id) {
  if (!lists.some(l => l.id === id)) return;
  activeListId = id;
  _save();
}

// Creates an empty list and makes it the active one.
export function addList(name) {
  const list = _makeList({ name: name.trim() });
  lists.push(list);
  activeListId = list.id;
  _save();
}

export function renameActiveList(name) {
  if (!name.trim()) return;
  getActiveList().name = name.trim();
  _save();
}

// Deletes the active list. Undoable with restoreRemoved(). The app always needs
// one list, so the last can't be deleted: returns false.
export function deleteActiveList() {
  if (lists.length === 1) return false;
  const list = getActiveList();
  const index = lists.indexOf(list);
  lists.splice(index, 1);
  activeListId = lists[Math.max(0, index - 1)].id;
  undoLastRemoval = () => {
    lists.splice(index, 0, list);
    activeListId = list.id;
    _save();
  };
  _save();
  return true;
}

// ── Locations ─────────────────────────────────────────────────────────

export function hasAnyLocation() {
  return lists.some(l => l.locations.length > 0);
}

// Adds a location to a list. Saving again at the same branch replaces it.
export function saveLocation(listId, { lat, lng }) {
  const list = lists.find(l => l.id === listId);
  if (!list) return;
  list.locations = list.locations.filter(
    known => metresBetween(known, { lat, lng }) > STORE_RADIUS_M);
  list.locations.push({ lat, lng });
  _save();
}

export function forgetActiveLocations() {
  getActiveList().locations = [];
  _save();
}

export function getListsNear(position) {
  return lists.filter(l => l.locations.some(location => isNear(position, location)));
}

// Remembers that we asked about these stores, so reopening the app in the same
// place doesn't ask again straight away.
export function rememberLocationAnswer(listIds) {
  lastLocationAnswer = { listIds, at: Date.now() };
  _save();
}

export function wasRecentlyAsked(listIds) {
  return lastLocationAnswer !== null &&
    Date.now() - lastLocationAnswer.at < ASK_AGAIN_MS &&
    lastLocationAnswer.listIds.join() === listIds.join();
}

// ── Items ─────────────────────────────────────────────────────────────

function _columnItems(list, column) {
  return list.items
    .filter(i => i.column === column)
    .sort((a, b) => a.order - b.order);
}

function _maxOrder(column) {
  const col = getItems(column);
  return col.length ? Math.max(...col.map(i => i.order)) : -1;
}

export function getItems(column) {
  return _columnItems(getActiveList(), column);
}

export function addItem(text) {
  getActiveList().items.push({
    id: _newId(),
    text: text.trim(),
    column: 'list',
    order: _maxOrder('list') + 1,
  });
  _save();
}

// Takes the given items out of the Shopping List column, remembering them and
// their positions (latest removal only) for restoreRemoved().
function _removeFromList(ids) {
  const list = getActiveList();
  const removed = getItems('list')
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => ids.includes(item.id));
  list.items = list.items.filter(i => !ids.includes(i.id));
  undoLastRemoval = () => {
    // Renumber the column: other items may have been added or dragged since.
    const ordered = _columnItems(list, 'list');
    removed.forEach(({ item, index }) => { // top to bottom, so each index is right
      ordered.splice(index, 0, item);
      list.items.push(item);
    });
    ordered.forEach((item, index) => { item.order = index; });
    _save();
  };
  _save();
}

export function removeItem(id) {
  _removeFromList([id]);
}

// Clears all Shopping List items. Undoable with restoreRemoved().
export function clearList() {
  _removeFromList(getItems('list').map(i => i.id));
}

// Puts back whatever was last removed: an item, a cleared column or a list.
export function restoreRemoved() {
  undoLastRemoval?.();
  undoLastRemoval = null;
}

export function forgetRemoved() {
  undoLastRemoval = null;
}

// Moves an item to the opposite column, appending it at the end.
export function moveItem(id) {
  const item = getActiveList().items.find(i => i.id === id);
  if (!item) return;
  const dest = item.column === 'list' ? 'cart' : 'list';
  const order = _maxOrder(dest) + 1;
  item.column = dest;
  item.order = order;
  _save();
}

// Called after a drag — orderedIds is the full ID array for that column in new order.
// Also updates the column field, so cross-column drags are handled here too.
export function reorderItems(column, orderedIds) {
  orderedIds.forEach((id, index) => {
    const item = getActiveList().items.find(i => i.id === id);
    if (item) {
      item.column = column;
      item.order = index;
    }
  });
  _save();
}

// ── Checkout ──────────────────────────────────────────────────────────

// Deletes every list's checkout stash that is too old to undo. Returns how many
// ms the active list's stash has left, or 0 if there is nothing to undo.
export function expireCheckouts() {
  const msLeft = (list) =>
    list.lastCheckout ? list.lastCheckoutAt + CHECKOUT_UNDO_MS - Date.now() : 0;
  const expired = lists.filter(l => l.lastCheckout && msLeft(l) <= 0);
  expired.forEach(list => {
    list.lastCheckout = null;
    list.lastCheckoutAt = null;
  });
  if (expired.length > 0) _save();
  return msLeft(getActiveList());
}

// Clears the cart and stashes items for one-level undo. Returns false if cart empty.
export function checkoutCart() {
  const list = getActiveList();
  const cartItems = getItems('cart');
  if (cartItems.length === 0) return false;
  list.lastCheckout = cartItems; // already sorted by order
  list.lastCheckoutAt = Date.now();
  list.items = list.items.filter(i => i.column !== 'cart');
  _save();
  return true;
}

// Restores the last stash back into the cart. Returns false if nothing to restore.
export function undoCheckout() {
  if (!expireCheckouts()) return false;
  const list = getActiveList();
  const base = _maxOrder('cart');
  list.lastCheckout.forEach((item, i) => {
    item.order = base + 1 + i;
    list.items.push(item);
  });
  list.lastCheckout = null;
  list.lastCheckoutAt = null;
  _save();
  return true;
}

// ── Onboarding ────────────────────────────────────────────────────────

export function hasSeenOnboarding() {
  return localStorage.getItem(ONBOARDING_KEY) === 'true';
}

export function dismissOnboarding() {
  localStorage.setItem(ONBOARDING_KEY, 'true');
}

_load();
