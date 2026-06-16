import { captureContextMenuImage } from "../src/background/capture/context-image";
import { captureVisibleTab } from "../src/background/capture/image";
import {
  capturePageViaMessage,
  isRestrictedPageUrl,
} from "../src/background/capture/page";
import { captureVideoFramesFromTab } from "../src/background/capture/site-video";
import {
  cancelGenerate,
  generateForModality,
  generateFromImage,
  generateFromPage,
} from "../src/background/generate";
import { OpenRouterError, testConnection } from "../src/background/openrouter";
import type {
  BackgroundRequest,
  BackgroundResponse,
  StreamEvent,
} from "../src/shared/messages";
import {
  PENDING_CONTEXT_IMAGE_KEY,
  type PendingContextImage,
} from "../src/shared/constants";
import { POPUP_PORT_NAME } from "../src/shared/messages";
import {
  clearLastResult,
  clearResultForModality,
  getLastResult,
  getResultsByModality,
  getSettings,
  saveSettings,
} from "../src/shared/storage";
import type { CaptureModality } from "../src/shared/types";

const CONTENT_SCRIPT_ID = "markdown-anything-content";

export default defineBackground(() => {
  void registerContentScriptOnInstall();
  setupContextMenus();
  setupCommands();

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== POPUP_PORT_NAME) return;

    port.onMessage.addListener(async (msg: BackgroundRequest) => {
      try {
        if (msg.type === "CANCEL_GENERATE") {
          cancelGenerate();
          port.postMessage({ type: "stream_error", error: "Cancelled" });
          return;
        }

        if (msg.type === "GENERATE") {
          await handleGenerate(msg.modality, msg.tabId, port);
          return;
        }

        if (msg.type === "GENERATE_CONTEXT_IMAGE") {
          await handleGenerateContextImage(msg.srcUrl, msg.tabId, port);
          return;
        }
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        port.postMessage({ type: "stream_error", error } satisfies StreamEvent);
      }
    });
  });

  chrome.runtime.onMessage.addListener(
    (message: BackgroundRequest, _sender, sendResponse) => {
      handleMessage(message)
        .then((res) => sendResponse(res))
        .catch((e) =>
          sendResponse({
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          }),
        );
      return true;
    },
  );
});

async function registerContentScriptOnInstall(): Promise<void> {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [CONTENT_SCRIPT_ID],
    });
    if (existing.length > 0) return;

    await chrome.scripting.registerContentScripts([
      {
        id: CONTENT_SCRIPT_ID,
        js: ["content-scripts/content.js"],
        matches: ["http://*/*", "https://*/*"],
        runAt: "document_idle",
      },
    ]);
  } catch {
    /* activeTab + on-demand inject still works */
  }
}

function setupContextMenus(): void {
  chrome.runtime.onInstalled.addListener(() => {
    void registerContentScriptOnInstall();
    chrome.contextMenus.create({
      id: "convert-page",
      title: "Convert page to Markdown prompt",
      contexts: ["page"],
    });
    chrome.contextMenus.create({
      id: "convert-image",
      title: "Image → regeneration prompt",
      contexts: ["image"],
    });
  });

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (!tab?.id) return;
    if (info.menuItemId === "convert-page") {
      await runGenerateInBackground("page", tab.id);
    }
    if (info.menuItemId === "convert-image" && info.srcUrl) {
      await runImageFromContext(info.srcUrl, tab.id);
    }
  });
}

function setupCommands(): void {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== "convert-page") return;
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id) await runGenerateInBackground("page", tab.id);
  });
}

async function handleMessage(
  message: BackgroundRequest,
): Promise<BackgroundResponse> {
  switch (message.type) {
    case "GET_SETTINGS":
      return { ok: true, data: await getSettings() };

    case "SAVE_SETTINGS": {
      const data = await saveSettings(message.settings);
      return { ok: true, data };
    }

    case "TEST_CONNECTION": {
      const settings = await getSettings();
      const reply = await testConnection(settings);
      return { ok: true, data: reply };
    }

    case "GET_LAST_RESULT":
      return { ok: true, data: await getLastResult() };

    case "GET_MODALITY_RESULTS":
      return { ok: true, data: await getResultsByModality() };

    case "CLEAR_LAST_RESULT":
      await clearLastResult();
      return { ok: true, data: null };

    case "CLEAR_RESULT":
      await clearResultForModality(message.modality);
      return { ok: true, data: null };

    case "START_VIDEO_RECORD":
    case "STOP_VIDEO_RECORD":
      return {
        ok: false,
        error: "Tab recording removed. Open a Short/Reel and use Video → Generate.",
      };

    case "CANCEL_GENERATE":
      cancelGenerate();
      return { ok: true, data: null };

    case "SAVE_RESULT":
      await setLastResult(message.result);
      return { ok: true, data: null };

    case "GENERATE_FROM_PAGE": {
      const result = await generateFromPage(message.payload);
      return { ok: true, data: result };
    }

    case "GENERATE_FROM_IMAGE": {
      const result = await generateFromImage(message.payload);
      return { ok: true, data: result };
    }

    case "GENERATE_FROM_VIDEO": {
      const result = await generateFromVideo(message.payload);
      return { ok: true, data: result };
    }

    case "GENERATE":
    case "CAPTURE_IMAGE_TAB":
      return {
        ok: false,
        error: "Use popup port for streaming generate",
      };

    default:
      return { ok: false, error: "Unknown request" };
  }
}

async function resolveTargetTabId(tabId: number): Promise<number> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.id && !isRestrictedPageUrl(tab.url)) return tab.id;
  } catch {
    /* fall through */
  }
  const [active] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (!active?.id) {
    throw new Error("No active tab found");
  }
  if (isRestrictedPageUrl(active.url)) {
    throw new Error(
      "Cannot convert this page. Switch to a normal website tab (http/https).",
    );
  }
  return active.id;
}

function safePost(port: chrome.runtime.Port, event: StreamEvent): void {
  try {
    port.postMessage(event);
  } catch {
    /* popup closed */
  }
}

async function handleGenerateContextImage(
  srcUrl: string,
  tabId: number,
  port: chrome.runtime.Port,
): Promise<void> {
  const postDelta = (delta: string) => {
    safePost(port, { type: "stream_delta", delta });
  };
  const postStatus = (message: string) => {
    safePost(port, { type: "stream_status", message });
  };

  try {
    tabId = await resolveTargetTabId(tabId);
    postStatus("Writing image regeneration prompt…");
    const payload = await captureContextMenuImage(tabId, srcUrl);
    const result = await generateFromImage(payload, postDelta, postStatus);
    safePost(port, { type: "stream_done", result });
  } catch (e) {
    if (e instanceof OpenRouterError) {
      safePost(port, { type: "stream_error", error: e.message });
      return;
    }
    if (
      e instanceof Error &&
      (e.name === "AbortError" || e.message === "Aborted")
    ) {
      safePost(port, { type: "stream_error", error: "Cancelled" });
      return;
    }
    safePost(port, {
      type: "stream_error",
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

async function handleGenerate(
  modality: CaptureModality,
  tabId: number,
  port: chrome.runtime.Port,
): Promise<void> {
  const postDelta = (delta: string) => {
    safePost(port, { type: "stream_delta", delta });
  };
  const postStatus = (message: string) => {
    safePost(port, { type: "stream_status", message });
  };

  try {
    tabId = await resolveTargetTabId(tabId);
    const settings = await getSettings();

    if (modality === "page") {
      postStatus("Building frontend replication spec…");
    }
    if (modality === "image") {
      postStatus("Capturing screenshot…");
    }
    if (modality === "video") {
      postStatus("Capturing frames from video…");
    }

    const result = await generateForModality(
      modality,
      tabId,
      {
        page: (id) => capturePageViaMessage(id),
        image: async (id, windowId) => {
          return captureVisibleTab(id, windowId, settings);
        },
        video: (id, onProgress) =>
          captureVideoFramesFromTab(id, settings, onProgress),
      },
      postDelta,
      postStatus,
    );
    safePost(port, { type: "stream_done", result });
  } catch (e) {
    if (e instanceof OpenRouterError) {
      safePost(port, { type: "stream_error", error: e.message });
      return;
    }
    if (
      e instanceof Error &&
      (e.name === "AbortError" || e.message === "Aborted")
    ) {
      safePost(port, { type: "stream_error", error: "Cancelled" });
      return;
    }
    safePost(port, {
      type: "stream_error",
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

async function runGenerateInBackground(
  modality: CaptureModality,
  tabId: number,
): Promise<void> {
  try {
    tabId = await resolveTargetTabId(tabId);
    await generateForModality(modality, tabId, {
      page: (id) => capturePageViaMessage(id),
      image: async (id, windowId) => {
        const s = await getSettings();
        return captureVisibleTab(id, windowId, s);
      },
      video: async (id) => captureVideoFramesFromTab(id, await getSettings()),
    });
    await chrome.action.setBadgeText({ text: "✓" });
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), 3000);
  } catch {
    await chrome.action.setBadgeText({ text: "!" });
  }
}

async function runImageFromContext(
  srcUrl: string,
  tabId: number,
): Promise<void> {
  const pending: PendingContextImage = { srcUrl, tabId };
  await chrome.storage.session.set({ [PENDING_CONTEXT_IMAGE_KEY]: pending });

  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.windowId !== undefined) {
      await chrome.action.openPopup({ windowId: tab.windowId });
    } else {
      await chrome.action.openPopup();
    }
  } catch {
    /* Popup blocked — generate in background; user can open popup for last result */
    try {
      tabId = await resolveTargetTabId(tabId);
      const payload = await captureContextMenuImage(tabId, srcUrl);
      await generateFromImage(payload);
      await chrome.action.setBadgeText({ text: "✓" });
      setTimeout(() => chrome.action.setBadgeText({ text: "" }), 3000);
    } catch {
      await chrome.action.setBadgeText({ text: "!" });
    }
  }
}
