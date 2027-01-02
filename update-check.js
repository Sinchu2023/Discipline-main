/**
 * update-check.js
 * ------------------------------------------------------------
 * Purpose:
 *  - Register ./sw.js for offline support (http/https only).
 *  - Show a clean, non-intrusive #sw-update-banner when a new
 *    version is waiting, letting the user reload on their terms.
 *  - Zero unauthenticated GitHub API polling on page load.
 */
(function serviceWorkerUpdateCheck() {
  const BANNER_ID = "sw-update-banner";
  const RELOAD_BTN_ID = "sw-update-reload-btn";
  let reloading = false;
  let waitingWorker = null;

  function showUpdateBanner(worker) {
    if (!worker) return;
    waitingWorker = worker;

    let banner = document.getElementById(BANNER_ID);
    if (!banner) {
      banner = document.createElement("div");
      banner.id = BANNER_ID;
      banner.className = "sw-update-banner";
      banner.setAttribute("role", "status");
      banner.setAttribute("aria-live", "polite");

      const text = document.createElement("span");
      text.textContent = "New app version ready.";

      const btn = document.createElement("button");
      btn.id = RELOAD_BTN_ID;
      btn.type = "button";
      btn.className = "sw-update-reload-btn";
      btn.textContent = "Reload";

      btn.addEventListener("click", () => {
        btn.disabled = true;
        btn.textContent = "Updating…";
        if (waitingWorker) {
          waitingWorker.postMessage({ type: "SKIP_WAITING" });
        } else {
          window.location.reload();
        }
      });

      banner.appendChild(text);
      banner.appendChild(btn);
      document.body.appendChild(banner);
    }

    banner.hidden = false;
  }

  function watchInstallingWorker(registration) {
    const installing = registration.installing;
    if (!installing) return;

    installing.addEventListener("statechange", () => {
      if (installing.state === "installed" && navigator.serviceWorker.controller) {
        showUpdateBanner(registration.waiting || installing);
      }
    });
  }

  async function registerServiceWorker() {
    if (location.protocol !== "http:" && location.protocol !== "https:") {
      return;
    }
    if (!("serviceWorker" in navigator)) {
      return;
    }

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });

    try {
      const registration = await navigator.serviceWorker.register("./sw.js");

      if (registration.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(registration.waiting);
      }

      registration.addEventListener("updatefound", () => {
        watchInstallingWorker(registration);
      });
    } catch (err) {
      console.warn("Service worker registration skipped:", err?.message || err);
    }
  }

  function scheduleRegistration() {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => registerServiceWorker(), { timeout: 2500 });
    } else {
      window.setTimeout(registerServiceWorker, 1500);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleRegistration, { once: true });
  } else {
    scheduleRegistration();
  }
})();
