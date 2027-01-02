/**
 * sw.js — Offline-first Service Worker for Discipline Tracker Pro
 * ---------------------------------------------------------------------------
 * - Pre-caches the app shell so Main App & Fullscreen Timer open offline.
 * - Gracefully caches static fonts/CDN libraries at runtime.
 * - NEVER caches local AI/bridge traffic, Firebase Auth/Firestore, or GitHub API.
 */

const CACHE_NAME = "dt-pro-v2-2027-01-02";
const RUNTIME_CACHE_NAME = "dt-pro-runtime-v2-2027-01-02";

const APP_SHELL_URLS = [
  "./",
  "./index.html",
  "./fullscreen-timer/index.html",
  "./assets/css/app.css",
  "./assets/js/app.js",
  "./firebase-service.js",
  "./google-auth.js",
  "./update-check.js",
  "./manifest.json",
];

// Hosts that must NEVER be cached or intercepted (local AI, bridge, auth, live DB).
const BYPASS_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebaseinstallations.googleapis.com",
  "firebaselogging.googleapis.com",
  "api.github.com",
  "accounts.google.com",
  "apis.google.com",
  "oauth2.googleapis.com",
]);

// Known static CDN hosts safe for graceful offline runtime caching.
const STATIC_CDN_HOSTS = new Set([
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "cdn.sheetjs.com",
  "www.gstatic.com",
]);

function shouldBypass(request, url) {
  if (request.method !== "GET") return true;
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  if (request.headers.has("authorization") || request.headers.has("x-jarvis-token")) {
    return true;
  }

  const host = url.hostname.toLowerCase();
  if (BYPASS_HOSTS.has(host)) return true;
  if (host.endsWith(".firebaseio.com") || host.endsWith(".firestore.googleapis.com")) {
    return true;
  }
  if (url.port === "11434" || url.port === "17777") return true;

  // Never intercept Firebase Auth helper endpoints on any host or subpath.
  if (url.pathname.includes("/__/auth/")) return true;

  return false;
}

function canonicalKey(url) {
  const clean = new URL(url.href);
  clean.search = "";
  clean.hash = "";
  return clean.href;
}

function isCacheableResponse(response) {
  if (!response) return false;
  if (response.ok) return true;
  // Opaque responses happen on cross-origin font/CSS requests without CORS.
  return response.type === "opaque" && response.status === 0;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        APP_SHELL_URLS.map(async (assetUrl) => {
          const req = new Request(assetUrl, { cache: "reload" });
          const res = await fetch(req);
          if (res && res.ok) {
            await cache.put(assetUrl, res);
          }
        }),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function handleAppShellRequest(request, url) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
      if (url.search) {
        await cache.put(canonicalKey(url), networkResponse.clone());
      }
    }
    return networkResponse;
  } catch (_) {
    const exactMatch = await cache.match(request);
    if (exactMatch) return exactMatch;

    const relaxedMatch = await cache.match(canonicalKey(url), { ignoreSearch: true });
    if (relaxedMatch) return relaxedMatch;

    if (request.mode === "navigate") {
      if (url.pathname.includes("/fullscreen-timer/")) {
        const ftFallback = await cache.match("./fullscreen-timer/index.html", { ignoreSearch: true });
        if (ftFallback) return ftFallback;
      }
      const rootFallback = (await cache.match("./index.html")) || (await cache.match("./"));
      if (rootFallback) return rootFallback;
    }

    return new Response("Offline", {
      status: 503,
      statusText: "Offline",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function handleStaticCdnRequest(request) {
  const cache = await caches.open(RUNTIME_CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    // Quiet background refresh only when online.
    fetch(request)
      .then((fresh) => {
        if (isCacheableResponse(fresh)) {
          cache.put(request, fresh.clone()).catch(() => {});
        }
      })
      .catch(() => {});
    return cached;
  }

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (_) {
    return new Response("", { status: 504, statusText: "Offline CDN asset" });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }

  if (shouldBypass(request, url)) return;

  if (url.origin === self.location.origin) {
    event.respondWith(handleAppShellRequest(request, url));
    return;
  }

  if (STATIC_CDN_HOSTS.has(url.hostname.toLowerCase())) {
    event.respondWith(handleStaticCdnRequest(request));
  }
});
