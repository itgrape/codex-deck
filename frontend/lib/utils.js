import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function styleNonce() {
  const value = document.querySelector(
    'meta[name="deck-style-nonce"]',
  )?.content;
  return value === "__DECK_STYLE_NONCE__" ? undefined : value;
}

export function cn(...args) {
  return twMerge(clsx(args));
}

export function formatDate(value, timeZone) {
  return value
    ? new Date(value).toLocaleString("zh-CN", { hour12: false, timeZone })
    : "—";
}
