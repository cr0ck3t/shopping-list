// shopping-list — UI layer.
// Reads from / writes to state.js; never touches localStorage directly.
// All DOM construction lives here; all data logic lives in state.js.

import {
  getItems,
  expireLastCheckout,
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
  const undoMsLeft = expireLastCheckout();
  btnUndo.classList.toggle('hidden', undoMsLeft === 0);
  clearTimeout(checkoutUndoTimer);
  if (undoMsLeft > 0) checkoutUndoTimer = setTimeout(renderButtons, undoMsLeft);
}

function render() {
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

// ── Undo × or Clear all ────────────────────────────────────────────────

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
  if (!document.hidden) renderButtons();
});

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
