// Drives the shopping-list PWA end-to-end through the real UI.
// Prints one PASS/FAIL line per checklist step; exits 1 on any FAIL.
import { chromium } from 'playwright';

const URL = 'http://127.0.0.1:8123';
const SHOT_DIR = new globalThis.URL('.', import.meta.url).pathname;

let failures = 0;
function check(name, cond, detail = '') {
  const mark = cond ? 'PASS' : 'FAIL';
  if (!cond) failures++;
  console.log(`${mark}  ${name}${detail ? '  [' + detail + ']' : ''}`);
}

const listTexts = (page) =>
  page.$$eval('#list-items .item-text', els => els.map(e => e.textContent));
const cartTexts = (page) =>
  page.$$eval('#cart-items .item-text', els => els.map(e => e.textContent));

async function addItem(page, text) {
  await page.click('#btn-add');
  await page.fill('#new-item-input', text);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(60); // let any stray blur handler fire too
}

// Manual mouse drag with stepped moves so SortableJS sees real movement.
async function drag(page, fromSel, toSel, place /* 'before'|'after'|'center' */) {
  const from = await (await page.$(fromSel)).boundingBox();
  const to = await (await page.$(toSel)).boundingBox();
  const targetY =
    place === 'before' ? to.y + 4 :
    place === 'after'  ? to.y + to.height - 4 :
    to.y + to.height / 2;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(
      from.x + ((to.x + to.width / 2) - from.x) * (i / 12),
      from.y + (targetY - from.y) * (i / 12),
      { steps: 2 }
    );
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  await page.waitForTimeout(250); // onEnd's setTimeout re-render + animation
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 420, height: 800 } });

// Start from a clean slate.
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();

// Dismiss the onboarding dialog so it doesn't block pointer events during the suite.
// Using "Got it!" sets the dismissed flag, so reloads later in the test won't re-show it.
await page.click('#btn-onboarding-dismiss');
await page.waitForTimeout(60);

// ── Onboarding dialog ─────────────────────────────────────────────────
const dialogGone = await page.$eval('#onboarding', el => !el.open);
check('onboarding dialog dismissed on "Got it!"', dialogGone);

await page.reload();
await page.waitForTimeout(150);
const dialogNotOnReload = await page.$eval('#onboarding', el => !el.open);
check('onboarding does not reappear after "Got it!" + reload', dialogNotOnReload);

// ── Titles ────────────────────────────────────────────────────────────
const colTitles = await page.$$eval('.column-title', els => els.map(e => e.textContent));
check('columns titled "Shopping List" / "In The Cart"',
  colTitles[0] === 'Shopping List' && colTitles[1] === 'In The Cart', colTitles.join(' | '));

// ── Add: Enter adds exactly once (double-add regression) ──────────────
await addItem(page, 'Milk');
let list = await listTexts(page);
check('Enter adds the item exactly once', list.length === 1 && list[0] === 'Milk',
  JSON.stringify(list));

await addItem(page, 'Eggs');
await addItem(page, 'Bread');
list = await listTexts(page);
check('three items added', JSON.stringify(list) === JSON.stringify(['Milk', 'Eggs', 'Bread']),
  JSON.stringify(list));

// ── Probe: empty Enter adds nothing ───────────────────────────────────
await page.click('#btn-add');
await page.keyboard.press('Enter');
await page.waitForTimeout(60);
list = await listTexts(page);
check('PROBE empty Enter adds nothing', list.length === 3, JSON.stringify(list));

// ── Probe: Escape cancels without adding ──────────────────────────────
await page.click('#btn-add');
await page.fill('#new-item-input', 'Ghost item');
await page.keyboard.press('Escape');
await page.waitForTimeout(60);
list = await listTexts(page);
check('PROBE Escape cancels the add', list.length === 3, JSON.stringify(list));

// ── Probe: blur (tap elsewhere) commits exactly once ──────────────────
await page.click('#btn-add');
await page.fill('#new-item-input', 'Butter');
await page.click('.app-header'); // blur by tapping away
await page.waitForTimeout(60);
list = await listTexts(page);
check('PROBE blur commits exactly once',
  list.filter(t => t === 'Butter').length === 1 && list.length === 4, JSON.stringify(list));

// ── Probe: HTML in item text stays inert (XSS) ────────────────────────
await addItem(page, '<b>bold</b><img src=x onerror="window.xssFired=1">');
const boldCount = await page.$$eval('#list-items b, #list-items img', els => els.length);
const xssFired = await page.evaluate(() => window.xssFired === 1);
check('PROBE HTML in item text is rendered inert', boldCount === 0 && !xssFired,
  `elements=${boldCount} xssFired=${xssFired}`);
// remove the probe item via its × to also exercise remove-without-move
const probeLi = await page.$$('#list-items .item');
await (await probeLi[4].$('.item-remove')).click();
await page.waitForTimeout(60);
list = await listTexts(page);
let cart = await cartTexts(page);
check('× removes item without firing tap-to-move', list.length === 4 && cart.length === 0,
  `list=${JSON.stringify(list)} cart=${JSON.stringify(cart)}`);

// ── Tap to move, both directions ──────────────────────────────────────
await page.click('#list-items .item:has-text("Milk")');
await page.waitForTimeout(60);
list = await listTexts(page); cart = await cartTexts(page);
check('tap moves list → cart', !list.includes('Milk') && cart.includes('Milk'),
  `cart=${JSON.stringify(cart)}`);

await page.click('#cart-items .item:has-text("Milk")');
await page.waitForTimeout(60);
list = await listTexts(page); cart = await cartTexts(page);
check('tap moves cart → list (appends at end)',
  list[list.length - 1] === 'Milk' && cart.length === 0, JSON.stringify(list));

// ── Drag reorder within a column ──────────────────────────────────────
// list is [Eggs, Bread, Butter, Milk]; drag Milk to the top.
await drag(page, '#list-items .item:has-text("Milk")',
  '#list-items .item:has-text("Eggs")', 'before');
list = await listTexts(page);
check('drag reorders within column', JSON.stringify(list) === JSON.stringify(['Milk', 'Eggs', 'Bread', 'Butter']),
  JSON.stringify(list));
cart = await cartTexts(page);
check('reorder drag did not trigger tap-to-move', cart.length === 0, JSON.stringify(cart));

// ── Drag across columns ───────────────────────────────────────────────
await drag(page, '#list-items .item:has-text("Bread")', '#cart-items', 'center');
list = await listTexts(page); cart = await cartTexts(page);
check('drag moves item across columns',
  !list.includes('Bread') && cart.includes('Bread') && cart.length === 1,
  `list=${JSON.stringify(list)} cart=${JSON.stringify(cart)}`);

// ── Clear All: undo, then clear for good ──────────────────────────────
const beforeClear = JSON.stringify(await listTexts(page));
await page.click('#btn-clear-list');
await page.waitForTimeout(60);
list = await listTexts(page); cart = await cartTexts(page);
const clearMessage = await page.textContent('#undo-bar-text');
check('Clear All empties only the list and offers Undo',
  list.length === 0 && cart.length === 1 && clearMessage === 'Removed 3 items',
  `list=${JSON.stringify(list)} cart=${JSON.stringify(cart)} bar=${clearMessage}`);

await page.click('#btn-undo-remove');
await page.waitForTimeout(60);
list = await listTexts(page);
check('Undo restores the whole list in order', JSON.stringify(list) === beforeClear,
  JSON.stringify(list));

await page.click('#btn-clear-list');
await page.waitForTimeout(60);

// ── Checkout / Undo ───────────────────────────────────────────────────
await page.click('#cart-items .item:has-text("Bread")'); // oops-tap it back to list…
await page.waitForTimeout(60);
await page.click('#list-items .item:has-text("Bread")'); // …and into the cart again
await page.waitForTimeout(60);
await addItem(page, 'Coffee');
await page.click('#list-items .item:has-text("Coffee")');
await page.waitForTimeout(60);
cart = await cartTexts(page);
check('cart holds two items pre-checkout', cart.length === 2, JSON.stringify(cart));

await page.screenshot({ path: SHOT_DIR + 'board-before-checkout.png' });

await page.click('#btn-checkout');
await page.waitForTimeout(60);
cart = await cartTexts(page);
const undoVisible = await page.$eval('#btn-undo-checkout', el => !el.classList.contains('hidden'));
check('Checkout clears cart and reveals Undo', cart.length === 0 && undoVisible,
  `cart=${JSON.stringify(cart)} undoVisible=${undoVisible}`);

const checkoutDisabled = await page.$eval('#btn-checkout', el => el.disabled);
check('PROBE Checkout disabled on empty cart', checkoutDisabled);

await page.click('#btn-undo-checkout');
await page.waitForTimeout(60);
cart = await cartTexts(page);
const undoHidden = await page.$eval('#btn-undo-checkout', el => el.classList.contains('hidden'));
check('Undo restores cart and hides itself',
  cart.length === 2 && cart.includes('Bread') && cart.includes('Coffee') && undoHidden,
  JSON.stringify(cart));

// ── One-level stash: second checkout overwrites the first ─────────────
await page.click('#btn-checkout');            // stash #1: Bread+Coffee
await page.waitForTimeout(60);
await addItem(page, 'Tea');
await page.click('#list-items .item:has-text("Tea")');
await page.waitForTimeout(60);
await page.click('#btn-checkout');            // stash #2: Tea (overwrites #1)
await page.waitForTimeout(60);
await page.click('#btn-undo-checkout');
await page.waitForTimeout(60);
cart = await cartTexts(page);
check('second checkout overwrites stash (one level only)',
  JSON.stringify(cart) === JSON.stringify(['Tea']), JSON.stringify(cart));

// ── Persistence across reload ─────────────────────────────────────────
await addItem(page, 'Apples');
list = await listTexts(page); cart = await cartTexts(page);
const before = JSON.stringify({ list, cart });
await page.reload();
await page.waitForTimeout(150);
const after = JSON.stringify({ list: await listTexts(page), cart: await cartTexts(page) });
check('state survives a reload', before === after, `${before} vs ${after}`);

// ── Probe: undo stash survives reload too ─────────────────────────────
await page.click('#btn-checkout'); // cart has Tea
await page.waitForTimeout(60);
await page.reload();
await page.waitForTimeout(150);
const undoAfterReload = await page.$eval('#btn-undo-checkout', el => !el.classList.contains('hidden'));
await page.click('#btn-undo-checkout');
await page.waitForTimeout(60);
cart = await cartTexts(page);
check('PROBE undo stash survives reload', undoAfterReload && JSON.stringify(cart) === JSON.stringify(['Tea']),
  `visible=${undoAfterReload} cart=${JSON.stringify(cart)}`);

// ── Service worker registered (localhost = secure context) ────────────
const swActive = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(reg && (reg.active || reg.installing || reg.waiting));
});
check('service worker registers on localhost', swActive);

// Resolves once the worker has finished activating, i.e. its cache cleanup is done.
const waitForActiveWorker = () => page.evaluate(async () => {
  const { active } = await navigator.serviceWorker.ready;
  while (active.state !== 'activated') await new Promise(r => setTimeout(r, 20));
});

// ── Service worker cleanup only touches our own caches ────────────────
// Caches are shared by the whole origin, so on github.io a neighbouring app's
// cache sits right beside ours. Plant one of each, then force a fresh
// install/activate cycle by unregistering and reopening the app.
await waitForActiveWorker();
await page.evaluate(async () => {
  await caches.open('shopping-list-v0');
  await caches.open('neighbour-app-v1');
  await (await navigator.serviceWorker.getRegistration()).unregister();
});
await page.goto('about:blank'); // unregistering completes once no page uses the worker
await page.goto(URL);
await waitForActiveWorker();
const cacheNames = await page.evaluate(() => caches.keys());
check('SW activate deletes our old caches', !cacheNames.includes('shopping-list-v0'),
  cacheNames.join(', '));
check("SW activate leaves other apps' caches alone", cacheNames.includes('neighbour-app-v1'),
  cacheNames.join(', '));

// ── Offline: the app opens and works with no network ──────────────────
// Empty Chrome's ordinary HTTP cache first (this leaves the worker's cache alone).
// Otherwise it quietly supplies files missing from APP_SHELL and the test can't fail.
const devtools = await page.context().newCDPSession(page);
await devtools.send('Network.clearBrowserCache');
await page.context().setOffline(true);
// Control: an uncached file must be unreachable, or "offline" proves nothing.
const networkIsDown = await page.evaluate(() =>
  fetch('./package.json?offline-control', { cache: 'no-store' }).then(() => false, () => true));
check('CONTROL network is really down', networkIsDown);

const failedRequests = [];
page.on('requestfailed', req => failedRequests.push(req.url()));
const offlineLoad = await page.reload().catch(() => null); // null = the page never loaded
await page.waitForTimeout(150);
const shellLoaded = !!offlineLoad?.fromServiceWorker() && failedRequests.length === 0;
check('app shell loads offline from the service worker', shellLoaded,
  `failed=${JSON.stringify(failedRequests)}`);

if (shellLoaded) { // a half-loaded app would hang the clicks below
  await addItem(page, 'Offline oats');
  list = await listTexts(page);
}
check('adding an item works offline', shellLoaded && list.includes('Offline oats'),
  JSON.stringify(list));
await page.context().setOffline(false);

// ── Add form buttons, undo for ×, and undo expiry ─────────────────────
// A separate phone-sized touch browser with a fake clock, so 30 minutes takes no time.
const phoneContext = await browser.newContext({
  viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true,
});
const phone = await phoneContext.newPage();
await phone.clock.install();
await phone.goto(URL);
await phone.tap('#btn-onboarding-dismiss');
const isShown = (sel) => phone.$eval(sel, el => !el.classList.contains('hidden'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const inputFocused = () => phone.evaluate(() => document.activeElement.id === 'new-item-input');

await phone.tap('#btn-add');
await phone.fill('#new-item-input', 'Milk');
await phone.tap('#btn-add-another');
list = await listTexts(phone);
check('"Add another" adds once and keeps the form ready',
  same(list, ['Milk']) && await isShown('#add-form') && await inputFocused() &&
  await phone.inputValue('#new-item-input') === '', JSON.stringify(list));

await phone.tap('#btn-add-another');
check('PROBE "Add another" with no text adds nothing', same(await listTexts(phone), ['Milk']));
await phone.screenshot({ path: SHOT_DIR + 'board-add-form.png' });

await phone.fill('#new-item-input', 'Eggs');
await phone.tap('#btn-add-one');
list = await listTexts(phone);
check('"Add" adds once and closes the form',
  same(list, ['Milk', 'Eggs']) && !await isShown('#add-form'), JSON.stringify(list));

// Keyboard users Tab to the buttons, which moves focus out of the input.
await phone.tap('#btn-add');
await phone.fill('#new-item-input', 'Bread');
await phone.keyboard.press('Tab');
await phone.keyboard.press('Tab');
await phone.keyboard.press('Enter');
list = await listTexts(phone);
check('"Add another" works by keyboard, adding once',
  same(list, ['Milk', 'Eggs', 'Bread']) && await inputFocused(), JSON.stringify(list));
await phone.keyboard.press('Escape');

// Some phone browsers may drop focus as a button is pressed, before its click arrives.
await phone.tap('#btn-add');
await phone.fill('#new-item-input', 'Jam');
await phone.evaluate(() => {
  const button = document.getElementById('btn-add-another');
  button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  document.getElementById('new-item-input').blur();
});
const openAfterBlur = await isShown('#add-form');
await phone.tap('#btn-add-another');
list = await listTexts(phone);
check('PROBE "Add another" survives losing focus before the click',
  openAfterBlur && list.filter(t => t === 'Jam').length === 1 && await inputFocused(),
  JSON.stringify(list));

// The guard must not linger: leaving the form afterwards still saves the text.
await phone.fill('#new-item-input', 'Honey');
await phone.evaluate(() => document.getElementById('new-item-input').blur());
list = await listTexts(phone);
check('leaving the form after "Add another" still saves',
  list.filter(t => t === 'Honey').length === 1 && !await isShown('#add-form'), JSON.stringify(list));
await phone.tap('#list-items .item:has-text("Jam") .item-remove');
await phone.tap('#list-items .item:has-text("Honey") .item-remove');

const removeItemNamed = (name) => phone.tap(`#list-items .item:has-text("${name}") .item-remove`);
await removeItemNamed('Eggs');
check('× offers Undo', await isShown('#undo-bar') && same(await listTexts(phone), ['Milk', 'Bread']));
await phone.screenshot({ path: SHOT_DIR + 'board-undo-bar.png' });
await addItem(phone, 'Tea'); // a change in between must not disturb the restored position
await phone.tap('#btn-undo-remove');
list = await listTexts(phone);
check('Undo puts the item back in its old place',
  same(list, ['Milk', 'Eggs', 'Bread', 'Tea']) && !await isShown('#undo-bar'), JSON.stringify(list));

await removeItemNamed('Tea');
await phone.clock.runFor(5000);
await removeItemNamed('Bread');
await phone.clock.runFor(5000);
check('a second × restarts the 8 seconds', await isShown('#undo-bar'));
await phone.clock.runFor(4000);
check('× undo disappears after 8 seconds', !await isShown('#undo-bar'));

const savedCheckout = () => phone.evaluate(() =>
  JSON.parse(localStorage.getItem('shopping-list-stores')).lists[0].lastCheckout);
await phone.tap('#list-items .item:has-text("Milk")');
await phone.tap('#btn-checkout');
await phone.clock.runFor('29:00');
check('checkout undo still there after 29 minutes', await isShown('#btn-undo-checkout'));
await phone.clock.runFor('02:00');
check('checkout undo and its saved data gone after 31 minutes',
  !await isShown('#btn-undo-checkout') && await savedCheckout() === null);

// Same again, but with the app closed while the time passes.
await phone.tap('#list-items .item:has-text("Eggs")');
await phone.tap('#btn-checkout');
await phone.evaluate(() => {
  const saved = JSON.parse(localStorage.getItem('shopping-list-stores'));
  saved.lists[0].lastCheckoutAt -= 31 * 60 * 1000;
  localStorage.setItem('shopping-list-stores', JSON.stringify(saved));
});
await phone.reload();
check('stale checkout undo is dropped when the app reopens',
  !await isShown('#btn-undo-checkout') && await savedCheckout() === null);

// ── Upgrading from the single-list versions ───────────────────────────
// Data saved by v8 and earlier also has no timestamp: it must stay undoable.
const oldData = JSON.stringify({
  items: [
    { id: 'b', text: 'Old bread', column: 'list', order: 1 },
    { id: 'a', text: 'Old apples', column: 'list', order: 0 },
  ],
  lastCheckout: [{ id: 'old', text: 'Old milk', column: 'cart', order: 0 }],
});
await phone.evaluate((data) => {
  localStorage.removeItem('shopping-list-stores');
  localStorage.setItem('shopping-list', data);
}, oldData);
await phone.reload();
list = await listTexts(phone);
check('items saved by an older version become the first list',
  same(list, ['Old apples', 'Old bread']), JSON.stringify(list));
check('upgrading leaves the old data in place for a rollback',
  await phone.evaluate(() => localStorage.getItem('shopping-list')) === oldData);
await phone.tap('#btn-undo-checkout');
check('checkout undo saved by an older version still works',
  same(await cartTexts(phone), ['Old milk']));

// ── Lists: one per store ──────────────────────────────────────────────
const activeName = () => phone.textContent('#active-list-name');
const isOpen = (sel) => phone.$eval(sel, el => el.open);
async function newList(name) {
  await phone.tap('#btn-lists');
  await phone.fill('#new-list-input', name);
  await phone.tap('#btn-new-list');
}
async function chooseList(name) {
  await phone.tap('#btn-lists');
  await phone.tap(`#list-choices .list-choice:text-is("${name}")`);
}

await phone.tap('#btn-lists');
await phone.fill('#rename-input', 'Grocer');
await phone.keyboard.press('Escape');
check('renaming a list sticks, even when closed with Escape', await activeName() === 'Grocer');

await newList('Costco');
check('a new list opens empty',
  await activeName() === 'Costco' && same(await listTexts(phone), []) && !await isOpen('#lists-dialog'));
await addItem(phone, 'Paper towels');
await chooseList('Grocer');
list = await listTexts(phone);
check('each list keeps its own items', same(list, ['Old apples', 'Old bread']), JSON.stringify(list));

await phone.tap('#btn-checkout');
await chooseList('Costco');
check("one list's checkout undo doesn't show on another", !await isShown('#btn-undo-checkout'));
await phone.reload();
check('the app reopens on the last list used',
  await activeName() === 'Costco' && same(await listTexts(phone), ['Paper towels']));

await phone.tap('#btn-lists');
await phone.screenshot({ path: SHOT_DIR + 'board-lists.png' });
await phone.tap('#btn-delete-list');
const nameAfterDelete = await activeName();
await phone.tap('#btn-undo-remove');
check('deleting a list can be undone, items included',
  nameAfterDelete === 'Grocer' && await activeName() === 'Costco' &&
  same(await listTexts(phone), ['Paper towels']));

await newList('<img src=x onerror="window.xssFired=1">');
await phone.tap('#btn-lists');
check('PROBE HTML in a list name is rendered inert',
  await phone.$$eval('.app-header img, dialog img', els => els.length) === 0 &&
  !await phone.evaluate(() => window.xssFired));
await phone.tap('#btn-delete-list');

// ── Location: offer the right list ────────────────────────────────────
// 0.001 degrees of latitude is about 111 m.
const costcoEast = { latitude: 49.2, longitude: -123.1, accuracy: 20 };
const costcoWest = { latitude: 49.3, longitude: -123.2, accuracy: 20 };
const home       = { latitude: 49.0, longitude: -123.0, accuracy: 20 };
const goTo = (place) => phoneContext.setGeolocation(place);
const statusText = () => phone.textContent('#location-status');
async function saveLocationHere() {
  await phone.tap('#btn-lists');
  await phone.tap('#btn-save-location');
  await phone.waitForFunction(() => !document.getElementById('btn-save-location').disabled);
  const status = await statusText();
  await phone.tap('#btn-lists-done');
  return status;
}
async function reopenApp() {
  await phone.reload();
  await phone.waitForTimeout(300); // real time, for the position to arrive
}

// Pretend two hours have passed since the app last asked about a store.
const ageLastAnswer = () => phone.evaluate(() => {
  const saved = JSON.parse(localStorage.getItem('shopping-list-stores'));
  saved.lastLocationAnswer.at -= 121 * 60 * 1000;
  localStorage.setItem('shopping-list-stores', JSON.stringify(saved));
});

await chooseList('Costco');
await goTo(costcoEast);
const deniedStatus = await saveLocationHere(); // permission not granted yet
check('blocked location is explained and saves nothing', deniedStatus.startsWith('Not saved'),
  deniedStatus);

await phoneContext.grantPermissions(['geolocation']);
await goTo({ ...costcoEast, accuracy: 900 });
const vagueStatus = await saveLocationHere();
check('a vague position is refused', vagueStatus.includes('900 m'), vagueStatus);

await goTo(costcoEast);
await saveLocationHere();
const savedAgain = await saveLocationHere();
await goTo(costcoWest);
const savedBoth = await saveLocationHere();
check('one list holds several branches, without duplicates',
  savedAgain === '1 location saved' && savedBoth === '2 locations saved',
  `${savedAgain} / ${savedBoth}`);

await chooseList('Grocer');
await goTo(home);
await reopenApp();
check('no question away from any store',
  !await isOpen('#nearby-dialog') && await activeName() === 'Grocer');

await goTo({ ...costcoEast, latitude: 49.201 }); // 111 m away
await reopenApp();
check('no question just after saving that location', !await isOpen('#nearby-dialog'));
await ageLastAnswer();
await reopenApp();
const question = await phone.textContent('#nearby-title');
check('at a store, the app asks before switching',
  await isOpen('#nearby-dialog') && question === 'Are you at Costco?' &&
  await activeName() === 'Grocer', question);
await phone.screenshot({ path: SHOT_DIR + 'board-nearby.png' });
await phone.tap('#btn-nearby-stay');
await reopenApp();
check('"Stay" keeps the list and is not asked again on reopening',
  await activeName() === 'Grocer' && !await isOpen('#nearby-dialog'));

// Two hours on, it's a new trip.
await ageLastAnswer();
await goTo(home);
await reopenApp();
await goTo(costcoWest);
await phone.tap('#btn-add');
await phone.fill('#new-item-input', 'Half-typed');
await phone.clock.runFor('06:00');
await phone.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await phone.waitForTimeout(300);
await phone.clock.runFor(1500);
check('the question waits while you are typing', !await isOpen('#nearby-dialog'));
await phone.fill('#new-item-input', '');
await phone.keyboard.press('Escape');
await phone.clock.runFor(1500);
check('coming back to the app at another branch asks too', await isOpen('#nearby-dialog'));
await phone.tap('#nearby-choices .list-choice');
check('"Open" switches to that store',
  await activeName() === 'Costco' && same(await listTexts(phone), ['Paper towels']));
await reopenApp();
check('no question when the right list is already open', !await isOpen('#nearby-dialog'));

await newList('Pharmacy');
await saveLocationHere(); // same spot as Costco West, like two shops in a mall
await chooseList('Grocer');
await ageLastAnswer();
await reopenApp();
const offered = await phone.$$eval('#nearby-choices .list-choice', els => els.map(e => e.textContent));
check('two stores in one place are both offered',
  await isOpen('#nearby-dialog') && same(offered, ['Open Costco', 'Open Pharmacy']),
  JSON.stringify(offered));
await phoneContext.close();

await page.screenshot({ path: SHOT_DIR + 'board-final.png' });
await browser.close();

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
