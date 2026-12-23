// Admin page screen lock: a simple password popup in front of the Admin page.
// It is not real security (the site is public); it only stops a casual visitor.

import { ADMIN_PASSWORD_SHA256 } from "./admin-config.js?v=31";

const SESSION_KEY = "lfg-admin-unlocked-v1";
const DEVICE_KEY = "lfg-admin-device-unlocked-v1";

function storageGet(kind, key) {
  try {
    return window[kind].getItem(key);
  } catch {
    return null;
  }
}

function storageSet(kind, key, value) {
  try {
    window[kind].setItem(key, value);
  } catch {
    // Private mode or storage off: the page stays locked for this visit.
  }
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const gate = document.getElementById("admin-gate");
if (gate) {
  const unlocked =
    storageGet("sessionStorage", SESSION_KEY) === "1" ||
    storageGet("localStorage", DEVICE_KEY) === "1";
  if (unlocked) {
    gate.remove();
  } else {
    const form = document.getElementById("admin-gate-form");
    const input = document.getElementById("admin-gate-password");
    const keep = document.getElementById("admin-gate-keep");
    const msg = document.getElementById("admin-gate-msg");
    if (input) input.focus();
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        msg.textContent = "";
        const value = input.value;
        if (!value) {
          msg.textContent = "Enter the password.";
          return;
        }
        if (!window.crypto || !crypto.subtle) {
          msg.textContent = "This browser cannot check the password here. Use the HTTPS site.";
          return;
        }
        let ok = false;
        try {
          ok = (await sha256Hex(value)) === ADMIN_PASSWORD_SHA256;
        } catch {
          ok = false;
        }
        if (!ok) {
          msg.textContent = "Wrong password. Try again.";
          input.select();
          return;
        }
        storageSet("sessionStorage", SESSION_KEY, "1");
        if (keep && keep.checked) storageSet("localStorage", DEVICE_KEY, "1");
        gate.remove();
      });
    }
  }
}
