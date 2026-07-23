// shopping-list — entry point.

// Register the service worker so the app keeps working offline after the
// first visit. Registration is async and non-blocking; the page doesn't wait.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}
