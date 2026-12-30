// shopping-list — UI layer.
// Reads from / writes to state.js; never touches localStorage directly.
// All DOM construction lives here; all data logic lives in state.js.

import {
  getLists,
  getActiveList,
  switchList,
  addList,
  renameActiveList,
  deleteActiveList,
  hasAnyLocation,
  saveLocation,
  forgetActiveLocations,
  getListsNear,
  rememberLocationAnswer,
  wasRecentlyAsked,
  getItems,
  expireCheckouts,
  addItem,
  removeItem,
  restoreRemoved,
  forgetRemoved,
  moveItem,
  reorderItems,
  checkoutCart,
  undoCheckout,
  clearList,
  hasSeenOnboarding,
  dismissOnboarding,
} from './state.js';
import { getPosition, STORE_RADIUS_M } from './location.js';

// ── DOM refs ──────────────────────────────────────────────────────────

const listItemsEl    = document.getElementById('list-items');
const cartItemsEl    = document.getElementById('cart-items');
const btnAdd         = document.getElementById('btn-add');
const addForm        = document.getElementById('add-form');
const newItemInput   = document.getElementById('new-item-input');
const btnAddOne      = document.getElementById('btn-add-one');
const btnAddAnother  = document.getElementById('btn-add-another');
const btnClearList   = document.getElementById('btn-clear-list');
const btnCheckout    = document.getElementById('btn-checkout');
const btnUndo        = document.getElementById('btn-undo-checkout');
const btnLists       = document.getElementById('btn-lists');
const activeListName = document.getElementById('active-list-name');
const undoBar        = document.getElementById('undo-bar');
const undoBarText    = document.getElementById('undo-bar-text');
const btnUndoRemove  = document.getElementById('btn-undo-remove');

// ── SortableJS instances ──────────────────────────────────────────────

let sortableList = null;
let sortableCart = null;

// Set true in onStart, cleared on the next tick after onEnd. The click
// handlers check this to distinguish a tap from a completed drag.
let wasDragged = false;

function buildSortableOptions(column) {
  return {
    group:           'shopping',   // same name = cross-column dragging
    animation:       150,
    delay:           200,          // ms before a touch is treated as a drag…
    delayOnTouchOnly: true,        // …but only on touch, not with a mouse
    ghostClass:      'sortable-ghost',
    dragClass:       'sortable-drag',

    onStart() {
      wasDragged = true;
    },

    onEnd(evt) {
      // Read the new DOM order from both lists (SortableJS has already moved
      // the element) and push the changes into state.
      const fromColumn = evt.from.dataset.column;
      const toColumn   = evt.to.dataset.column;

      const fromIds = [...evt.from.children].map(li => li.dataset.id);
      reorderItems(fromColumn, fromIds);

      if (fromColumn !== toColumn) {
        const toIds = [...evt.to.children].map(li => li.dataset.id);
        reorderItems(toColumn, toIds);
      }

      // Re-render so × buttons and disabled states stay consistent,
      // but let the drag-end animation finish first.
      setTimeout(() => {
        wasDragged = false;
        render();
      }, 0);
    },
  };
}

function initSortable() {
  if (sortableList) sortableList.destroy();
  if (sortableCart) sortableCart.destroy();
  sortableList = Sortable.create(listItemsEl, buildSortableOptions('list'));
  sortableCart = Sortable.create(cartItemsEl, buildSortableOptions('cart'));
}

// ── Rendering ─────────────────────────────────────────────────────────

function makeItemEl(item) {
  const li = document.createElement('li');
  li.className = 'item';
  li.dataset.id = item.id;

  const text = document.createElement('span');
  text.className = 'item-text';
  text.textContent = item.text;
  li.appendChild(text);

  if (item.column === 'list') {
    const removeBtn = document.createElement('button');
    removeBtn.className = 'item-remove';
    removeBtn.setAttribute('aria-label', `Remove ${item.text}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation(); // don't fire the tap-to-move on the parent li
      removeItem(item.id);
      render();
      showUndoBar(item.text);
    });
    li.appendChild(removeBtn);
  }

  li.addEventListener('click', () => {
    if (wasDragged) return; // this touch ended a drag, not a tap
    moveItem(item.id);
    render();
  });

  return li;
}

function renderColumn(column) {
  const el = column === 'list' ? listItemsEl : cartItemsEl;
  const fragment = document.createDocumentFragment();
  getItems(column).forEach(item => fragment.appendChild(makeItemEl(item)));
  el.innerHTML = '';
  el.appendChild(fragment);
}

let checkoutUndoTimer = null;

function renderButtons() {
  const listEmpty = getItems('list').length === 0;
  const cartEmpty = getItems('cart').length === 0;

  btnClearList.disabled = listEmpty;
  btnCheckout.disabled  = cartEmpty;

  // Come back when the undo runs out, so it disappears even if nobody taps anything.
  const undoMsLeft = expireCheckouts();
  btnUndo.classList.toggle('hidden', undoMsLeft === 0);
  clearTimeout(checkoutUndoTimer);
  if (undoMsLeft > 0) checkoutUndoTimer = setTimeout(renderButtons, undoMsLeft);
}

function render() {
  activeListName.textContent = getActiveList().name;
  renderColumn('list');
  renderColumn('cart');
  renderButtons();
  initSortable();
}

// ── Add-item flow ──────────────────────────────────────────────────────

function showAddForm() {
  btnAdd.classList.add('hidden');
  addForm.classList.remove('hidden');
  newItemInput.value = '';
  newItemInput.focus();
}

function hideAddForm() {
  // Clear before hiding: display:none on a focused input fires its blur event,
  // and the blur handler commits whatever text is still in the field. Clearing
  // here covers every exit path — Enter, Escape, and blur itself.
  newItemInput.value = '';
  addForm.classList.add('hidden');
  btnAdd.classList.remove('hidden');
}

function addTypedItem() {
  const text = newItemInput.value.trim();
  if (!text) return;
  addItem(text);
  render();
  listItemsEl.scrollTop = listItemsEl.scrollHeight; // new items land at the bottom
}

function commitAdd() {
  addTypedItem();
  hideAddForm();
}

// Closing and reopening gives a fresh, focused form, so the keyboard comes back
// even if the browser closed it.
function commitAndReopen() {
  commitAdd();
  showAddForm();
}

btnAdd.addEventListener('click', showAddForm);

newItemInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); commitAdd(); }
});

addForm.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { hideAddForm(); }
});

// True from pressing a form button until its click arrives. See focusout below.
let formButtonPressed = false;

document.addEventListener('pointerdown', (e) => {
  formButtonPressed = e.target === btnAddOne || e.target === btnAddAnother;
}, true);

btnAddOne.addEventListener('click', () => {
  formButtonPressed = false;
  commitAdd();
});
btnAddAnother.addEventListener('click', () => {
  formButtonPressed = false;
  commitAndReopen();
});

// Pressing a form button would normally take focus from the input. That would
// commit and hide the form before the click arrives, and close the phone's
// keyboard. Cancelling mousedown keeps focus in the input.
[btnAddOne, btnAddAnother].forEach(btn =>
  btn.addEventListener('mousedown', (e) => e.preventDefault()));

// Leaving the form commits if there's text and cancels if empty — friendlier than
// always cancelling. Tabbing between the input and its buttons isn't leaving, nor is
// pressing a button in a browser that drops focus despite the mousedown handler above.
addForm.addEventListener('focusout', (e) => {
  if (formButtonPressed) return;
  if (!addForm.contains(e.relatedTarget)) commitAdd();
});

// ── Undo ×, Clear all or a deleted list ────────────────────────────────────────────────

const REMOVE_UNDO_MS = 8000;
let undoBarTimer = null;

function showUndoBar(whatWasRemoved) {
  undoBarText.textContent = `Removed ${whatWasRemoved}`;
  undoBar.classList.remove('hidden');
  clearTimeout(undoBarTimer);
  undoBarTimer = setTimeout(() => {
    forgetRemoved();
    hideUndoBar();
  }, REMOVE_UNDO_MS);
}

function hideUndoBar() {
  clearTimeout(undoBarTimer);
  undoBar.classList.add('hidden');
}

btnUndoRemove.addEventListener('click', () => {
  restoreRemoved();
  render();
  hideUndoBar();
});

// ── Other button handlers ──────────────────────────────────────────────

btnClearList.addEventListener('click', () => {
  const count = getItems('list').length;
  clearList();
  render();
  showUndoBar(count === 1 ? '1 item' : `${count} items`);
});

btnCheckout.addEventListener('click', () => {
  if (checkoutCart()) render();
});

btnUndo.addEventListener('click', () => {
  undoCheckout();
  render(); // even if it had just expired, so the button goes away
});

// Phones pause timers in the background, so re-check the undo expiry on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  renderButtons();
  checkLocation();
});

// ── Lists dialog ───────────────────────────────────────────────────────

const listsDialog        = document.getElementById('lists-dialog');
const listChoices        = document.getElementById('list-choices');
const newListForm        = document.getElementById('new-list-form');
const newListInput       = document.getElementById('new-list-input');
const renameInput        = document.getElementById('rename-input');
const locationStatus     = document.getElementById('location-status');
const btnSaveLocation    = document.getElementById('btn-save-location');
const btnForgetLocations = document.getElementById('btn-forget-locations');
const btnDeleteList      = document.getElementById('btn-delete-list');

function makeListButton(list, onChoose) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'list-choice';
  button.textContent = list.name;
  button.addEventListener('click', () => onChoose(list));
  return button;
}

// Every deliberate change of list goes through here.
function openList(id) {
  switchList(id);
  hideUndoBar(); // its Undo belongs to the list we're leaving
  forgetRemoved();
  render();
}

function describeLocations() {
  const count = getActiveList().locations.length;
  if (count === 0) return 'No location saved. Save it while you’re at the store.';
  return count === 1 ? '1 location saved' : `${count} locations saved`;
}

function renderListsDialog() {
  const active = getActiveList();
  listChoices.replaceChildren(...getLists().map(list => {
    const button = makeListButton(list, () => {
      openList(list.id);
      listsDialog.close();
    });
    if (list === active) button.setAttribute('aria-current', 'true');
    return button;
  }));
  renameInput.value = active.name;
  locationStatus.textContent = describeLocations();
  btnForgetLocations.classList.toggle('hidden', active.locations.length === 0);
  btnDeleteList.disabled = getLists().length === 1; // the app always needs one
}

btnLists.addEventListener('click', () => {
  newListInput.value = '';
  renderListsDialog();
  listsDialog.showModal();
});

document.getElementById('btn-lists-done').addEventListener('click', () => listsDialog.close());

newListForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!newListInput.value.trim()) return;
  addList(newListInput.value);
  openList(getActiveList().id);
  listsDialog.close();
});

// Saved on every keystroke, so there's no way to close the dialog and lose it.
renameInput.addEventListener('input', () => {
  renameActiveList(renameInput.value);
  render();
  listChoices.querySelector('[aria-current]').textContent = getActiveList().name;
});

btnDeleteList.addEventListener('click', () => {
  const { name } = getActiveList();
  if (!deleteActiveList()) return;
  listsDialog.close();
  render();
  showUndoBar(name);
});

btnSaveLocation.addEventListener('click', async () => {
  const listId = getActiveList().id; // the position can take seconds to arrive
  btnSaveLocation.disabled = true;
  locationStatus.textContent = 'Finding you…';
  let message;
  try {
    const position = await getPosition();
    if (position.accuracy > STORE_RADIUS_M) {
      message = `Not saved: your phone is only sure to within ${Math.round(position.accuracy)} m. ` +
        'Try again near the entrance.';
    } else {
      saveLocation(listId, position);
      // You've just told us where you are, so don't ask about it on the next open.
      rememberLocationAnswer(getListsNear(position).map(l => l.id));
    }
  } catch (error) {
    message = error.code === 1 // PERMISSION_DENIED
      ? 'Not saved: location is blocked for this app in your phone’s settings.'
      : 'Not saved: couldn’t find your location. Try again near the entrance.';
  }
  btnSaveLocation.disabled = false;
  if (listsDialog.open && getActiveList().id === listId) {
    renderListsDialog();
    if (message) locationStatus.textContent = message;
  }
});

btnForgetLocations.addEventListener('click', () => {
  forgetActiveLocations();
  renderListsDialog();
});

// ── Offer the right list for where we are ──────────────────────────────

const nearbyDialog  = document.getElementById('nearby-dialog');
const nearbyTitle   = document.getElementById('nearby-title');
const nearbyChoices = document.getElementById('nearby-choices');
const btnNearbyStay = document.getElementById('btn-nearby-stay');

const CHECK_AGAIN_MS = 5 * 60 * 1000;
let lastLocationCheckAt = 0;
let askedAboutIds = []; // the stores in the question on screen

const isBusy = () =>
  wasDragged || !addForm.classList.contains('hidden') || !!document.querySelector('dialog[open]');

async function checkLocation() {
  // No saved locations means the feature isn't in use, so never ask for permission.
  if (!hasAnyLocation() || Date.now() - lastLocationCheckAt < CHECK_AGAIN_MS) return;
  lastLocationCheckAt = Date.now();
  const listIdAtStart = getActiveList().id;

  let position;
  try {
    position = await getPosition();
  } catch {
    return; // denied or no signal: carry on with the last list used
  }
  offerNearbyLists(position, listIdAtStart);
}

function offerNearbyLists(position, listIdAtStart) {
  if (getActiveList().id !== listIdAtStart) return; // they've already picked a list
  if (isBusy()) { // don't interrupt typing or dragging
    setTimeout(() => offerNearbyLists(position, listIdAtStart), 1000);
    return;
  }
  const active = getActiveList();
  const nearby = getListsNear(position);
  const others = nearby.filter(list => list !== active);
  askedAboutIds = nearby.map(list => list.id);
  if (others.length === 0 || wasRecentlyAsked(askedAboutIds)) return;

  nearbyTitle.textContent = nearby.length === 1
    ? `Are you at ${nearby[0].name}?`
    : 'Which store are you at?';
  nearbyChoices.replaceChildren(...others.map(list => {
    const button = makeListButton(list, () => {
      openList(list.id);
      closeNearbyDialog();
    });
    button.textContent = `Open ${list.name}`;
    return button;
  }));
  btnNearbyStay.textContent = `Stay on ${active.name}`;
  nearbyDialog.showModal();
}

// Saves the answer straight away. The dialog's own close event comes a moment
// later, and is lost if the app is closed first.
function closeNearbyDialog() {
  rememberLocationAnswer(askedAboutIds);
  nearbyDialog.close();
}

btnNearbyStay.addEventListener('click', closeNearbyDialog);
// The back button or Escape counts as an answer too.
nearbyDialog.addEventListener('cancel', () => rememberLocationAnswer(askedAboutIds));

// ── Service worker ─────────────────────────────────────────────────────

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}

// ── Boot ───────────────────────────────────────────────────────────────

render();

// ── Onboarding ─────────────────────────────────────────────────────────

const onboardingDialog = document.getElementById('onboarding');

if (!hasSeenOnboarding()) {
  onboardingDialog.showModal();
}

document.getElementById('btn-onboarding-later').addEventListener('click', () => {
  onboardingDialog.close();
});

document.getElementById('btn-onboarding-dismiss').addEventListener('click', () => {
  dismissOnboarding();
  onboardingDialog.close();
});

// Last, so that it waits for the onboarding dialog if that's open.
checkLocation();
