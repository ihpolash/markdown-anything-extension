import type { PageCapturePayload } from "../../shared/types";
import type { ContentRequest, ContentResponse } from "../../shared/messages";

const CONTENT_SCRIPT_FILE = "content-scripts/content.js";
const PING_TYPE = "PING" as const;

export function isRestrictedPageUrl(url: string | undefined): boolean {
  if (!url) return true;
  const u = url.toLowerCase();
  return (
    u.startsWith("chrome://") ||
    u.startsWith("chrome-extension://") ||
    u.startsWith("edge://") ||
    u.startsWith("about:") ||
    u.startsWith("devtools://") ||
    u.startsWith("view-source:") ||
    u.startsWith("file://") ||
    u.startsWith("https://chrome.google.com/webstore")
  );
}

async function pingContentScript(tabId: number): Promise<boolean> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: PING_TYPE,
    } satisfies ContentRequest)) as ContentResponse<string>;
    return response?.ok === true;
  } catch {
    return false;
  }
}

async function waitForContentScript(
  tabId: number,
  attempts = 10,
): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    if (await pingContentScript(tabId)) return;
    await new Promise((r) => setTimeout(r, 50 * (i + 1)));
  }
  throw new Error(
    "Could not connect to the page. Refresh the tab, then try again.",
  );
}

/**
 * Inject content script only once per page load.
 * Re-injecting invalidates WXT's prior script context and breaks messaging.
 */
export async function ensureContentScriptInjected(tabId: number): Promise<void> {
  if (await pingContentScript(tabId)) return;

  const tab = await chrome.tabs.get(tabId);
  if (isRestrictedPageUrl(tab.url)) {
    throw new Error(
      "This page cannot be read (browser internal or Web Store). Open a normal website tab.",
    );
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [CONTENT_SCRIPT_FILE],
    });
  } catch (e) {
    const msg =
      e instanceof Error ? e.message : "Failed to inject content script";
    throw new Error(
      `${msg}. Try refreshing the page — it may have been open before the extension loaded.`,
    );
  }

  await waitForContentScript(tabId);
}

export async function capturePageViaMessage(
  tabId: number,
): Promise<PageCapturePayload> {
  await ensureContentScriptInjected(tabId);

  let response: ContentResponse<PageCapturePayload>;
  try {
    response = (await chrome.tabs.sendMessage(tabId, {
      type: "EXTRACT_PAGE",
    } satisfies ContentRequest)) as ContentResponse<PageCapturePayload>;
  } catch (e) {
    const err = chrome.runtime.lastError?.message ?? (e instanceof Error ? e.message : String(e));
    throw new Error(
      `Page extraction failed: ${err}. Refresh the tab and try again.`,
    );
  }

  if (!response?.ok) {
    throw new Error(response?.error ?? "Failed to extract page");
  }
  if (!response.data) {
    throw new Error("Page extraction returned empty data");
  }
  return response.data;
}
