// Where the /demo page keeps the demo key once the server has accepted it (D-213): the browser's
// sessionStorage, so it lasts as long as this tab and is typed once per tab. It is readable by any
// script running on this app's pages in this tab. It is never put in an address or a cookie.
const NAME = "tufi_demo_key";

/** The key kept for this tab, or null. Null also when the browser gives no storage. */
export function storedDemoKey(): string | null {
  try {
    return window.sessionStorage.getItem(NAME) || null;
  } catch {
    return null;
  }
}

export function storeDemoKey(key: string): void {
  try {
    window.sessionStorage.setItem(NAME, key);
  } catch {
    // Without storage the key lives in the page's memory only, and is asked for again after a reload.
  }
}

export function forgetDemoKey(): void {
  try {
    window.sessionStorage.removeItem(NAME);
  } catch {
    // Nothing was stored.
  }
}
