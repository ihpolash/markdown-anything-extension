import {
  ensureContentScriptInjected,
} from "./page";
import type { ContentRequest, ContentResponse } from "../../shared/messages";
import type { ImageCapturePayload } from "../../shared/types";

export async function captureContextMenuImage(
  tabId: number,
  srcUrl: string,
): Promise<ImageCapturePayload> {
  await ensureContentScriptInjected(tabId);

  const response = (await chrome.tabs.sendMessage(tabId, {
    type: "CAPTURE_CONTEXT_IMAGE",
    srcUrl,
  } satisfies ContentRequest)) as ContentResponse<string>;

  if (!response?.ok) {
    throw new Error(response?.error ?? "Capture failed");
  }

  const tab = await chrome.tabs.get(tabId);
  return {
    dataUrl: response.data as string,
    source: "context_menu",
    pageUrl: tab.url,
  };
}
