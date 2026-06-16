import {
  MAX_VIDEO_FRAMES,
  MIN_VIDEO_FRAMES,
} from "../../shared/constants";
import type {
  VideoFrameCaptureResult,
  VideoPrepareResult,
} from "../../shared/site-video";
import type { ContentRequest, ContentResponse } from "../../shared/messages";
import type { UserSettings } from "../../shared/types";
import { isLikelyShortVideoPage } from "../../shared/site-video";
import {
  capturePageViaMessage,
  ensureContentScriptInjected,
  isRestrictedPageUrl,
} from "./page";

export async function captureVideoFramesFromTab(
  tabId: number,
  settings: UserSettings,
  onProgress?: (message: string) => void,
): Promise<VideoFrameCaptureResult> {
  const tab = await chrome.tabs.get(tabId);
  if (isRestrictedPageUrl(tab.url)) {
    throw new Error("Cannot read video from this tab. Open a Short/Reel in the browser.");
  }
  if (!isLikelyShortVideoPage(tab.url)) {
    throw new Error(
      "Open YouTube Shorts, TikTok, Instagram Reels, or Facebook Reels, then click Generate.",
    );
  }

  await ensureContentScriptInjected(tabId);

  onProgress?.("Preparing video…");

  const prep = (await chrome.tabs.sendMessage(tabId, {
    type: "PREPARE_VIDEO_CAPTURE",
    maxSeconds: settings.maxVideoSeconds,
    minFrames: MIN_VIDEO_FRAMES,
    maxFrames: MAX_VIDEO_FRAMES,
  } satisfies ContentRequest)) as ContentResponse<VideoPrepareResult>;

  if (!prep?.ok) {
    throw new Error(prep?.error ?? "Failed to prepare video capture");
  }

  const plan = prep.data as VideoPrepareResult;
  const frames: string[] = [];

  for (let i = 0; i < plan.frameTimesSec.length; i++) {
    onProgress?.(`Capturing frame ${i + 1}/${plan.frameCount}…`);

    const frameRes = (await chrome.tabs.sendMessage(tabId, {
      type: "CAPTURE_VIDEO_FRAME_AT",
      timeSec: plan.frameTimesSec[i],
    } satisfies ContentRequest)) as ContentResponse<string>;

    if (!frameRes?.ok) {
      throw new Error(frameRes?.error ?? `Failed at frame ${i + 1}`);
    }
    frames.push(frameRes.data as string);
  }

  return {
    platform: plan.platform,
    pageUrl: plan.pageUrl,
    title: plan.title,
    description: plan.description,
    durationSec: plan.durationSec,
    sampleFps: plan.sampleFps,
    frameTimesSec: plan.frameTimesSec,
    frames,
  };
}

export { capturePageViaMessage };
