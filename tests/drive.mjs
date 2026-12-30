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

// ── Clear All: cancel then confirm ────────────────────────────────────
page.once('dialog', d => d.dismiss());
await page.click('#btn-clear-list');
await page.waitForTimeout(60);
list = await listTexts(page);
check('Clear All cancel leaves list intact', list.length === 3, JSON.stringify(list));

page.once('dialog', d => d.accept());
await page.click('#btn-clear-list');
await page.waitForTimeout(60);
list = await listTexts(page); cart = await cartTexts(page);
check('Clear All confirm clears only the list', list.length === 0 && cart.length === 1,
  `list=${JSON.stringify(list)} cart=${JSON.stringify(cart)}`);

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

await page.screenshot({ path: SHOT_DIR + 'board-final.png' });
await browser.close();

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
