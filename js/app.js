// shopping-list — UI layer.
// Reads from / writes to state.js; never touches localStorage directly.
// All DOM construction lives here; all data logic lives in state.js.

import {
  getItems,
  hasLastCheckout,
  addItem,
  removeItem,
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
const btnClearList   = document.getElementById('btn-clear-list');
const btnCheckout    = document.getElementById('btn-checkout');
const btnUndo        = document.getElementById('btn-undo-checkout');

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

function renderButtons() {
  const listEmpty = getItems('list').length === 0;
  const cartEmpty = getItems('cart').length === 0;

  btnClearList.disabled = listEmpty;
  btnCheckout.disabled  = cartEmpty;
  btnUndo.classList.toggle('hidden', !hasLastCheckout());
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

function commitAdd() {
  const text = newItemInput.value.trim();
  if (text) {
    addItem(text);
    render();
  }
  hideAddForm();
}

btnAdd.addEventListener('click', showAddForm);

newItemInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); commitAdd(); }
  if (e.key === 'Escape') { hideAddForm(); }
});

// blur commits if there's text; cancels if empty — friendlier than always cancelling
newItemInput.addEventListener('blur', () => {
  if (newItemInput.value.trim()) {
    commitAdd();
  } else {
    hideAddForm();
  }
});

// ── Other button handlers ──────────────────────────────────────────────

btnClearList.addEventListener('click', () => {
  if (confirm('Clear all items from the shopping list?')) {
    clearList();
    render();
  }
});

btnCheckout.addEventListener('click', () => {
  if (checkoutCart()) render();
});

btnUndo.addEventListener('click', () => {
  if (undoCheckout()) render();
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
