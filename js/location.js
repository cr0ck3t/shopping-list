// shopping-list — location module.
// Asks the browser where we are and measures distances. Nothing here stores or
// sends a position: saving is state.js's job, and it stays on this device.

// How close counts as "at" a saved location.
export const STORE_RADIUS_M = 150;

// Resolves to { lat, lng, accuracy } (accuracy in metres). Rejects with the
// browser's error if location is denied, unavailable or too slow.
export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location is not available'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy,
      }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 } // always a fresh fix
    );
  });
}

// Distance between two { lat, lng } points (haversine formula).
export function metresBetween(a, b) {
  const EARTH_RADIUS_M = 6371000;
  const radians = (degrees) => degrees * Math.PI / 180;
  const halfLat = Math.sin(radians(b.lat - a.lat) / 2);
  const halfLng = Math.sin(radians(b.lng - a.lng) / 2);
  const h = halfLat ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * halfLng ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

// True if a position could be at a saved location. Indoor fixes are vague, so
// allow some of the phone's stated error. We only ever ask, never auto-switch,
// so a wrong guess here is cheap.
export function isNear(position, location) {
  const slack = Math.min(position.accuracy, STORE_RADIUS_M);
  return metresBetween(position, location) <= STORE_RADIUS_M + slack;
}
