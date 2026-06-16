import { resizeImageDataUrl } from "../../utils/image";
import type { ImageCapturePayload } from "../../shared/types";
import type { UserSettings } from "../../shared/types";

export async function captureVisibleTab(
  tabId: number,
  windowId: number,
  settings: UserSettings,
): Promise<ImageCapturePayload> {
  let dataUrl: string;

  try {
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: "jpeg",
      quality: Math.round(settings.jpegQuality * 100),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Screenshot failed: ${msg}. Try clicking the page tab first, then open the extension again.`,
    );
  }

  if (!dataUrl?.startsWith("data:image")) {
    throw new Error(
      "Screenshot was empty. Focus the browser tab (not this popup) and try again.",
    );
  }

  try {
    const resized = await resizeImageDataUrl(
      dataUrl,
      settings.maxImageWidth,
      settings.jpegQuality,
    );
    return { dataUrl: resized, source: "visible_tab" };
  } catch {
    return { dataUrl, source: "visible_tab" };
  }
}
