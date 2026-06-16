import { captureVideoFramesFromTab } from "./capture/site-video";
import {
  buildUserMessage,
  createCompletion,
  isProviderReturnedError,
  type CompletionResult,
} from "./openrouter";
import { MAX_FRAMES_TO_API } from "../shared/constants";
import { subsampleEvenly } from "../utils/video-frames-api";
import {
  buildImageRegenerateUserMessage,
  buildImageScreenshotUserMessage,
  buildPageUserMessage,
  buildVideoFramesUserMessage,
  polishImageMarkdown,
  polishRegenerateMarkdown,
  polishVideoRegenerateMarkdown,
  SYSTEM_PROMPT_IMAGE_REGENERATE,
  SYSTEM_PROMPT_IMAGE_SCREENSHOT,
  SYSTEM_PROMPT_PAGE,
  SYSTEM_PROMPT_VIDEO_REGENERATE,
} from "../shared/prompts";
import { buildWebappReplicationSpec } from "../shared/webapp-replication-spec";
import { prepareVideoForApi } from "./capture/video";
import type { VideoRecordResult } from "../shared/messages";
import { getSettings, setLastResult } from "../shared/storage";
import type {
  CaptureModality,
  GenerateResult,
  ImageCapturePayload,
  PageCapturePayload,
  VideoCapturePayload,
} from "../shared/types";
import type { OpenRouterContentPart } from "../shared/types";
import type { VideoFrameCaptureResult } from "../shared/site-video";

let abortController: AbortController | null = null;

export function cancelGenerate(): void {
  abortController?.abort();
  abortController = null;
}

export async function generateFromPage(
  payload: PageCapturePayload,
  onDelta?: (text: string) => void,
): Promise<GenerateResult> {
  const settings = await getSettings();
  abortController = new AbortController();

  if (payload.pageKind === "webapp") {
    const markdown = buildWebappReplicationSpec(payload);

    const generateResult: GenerateResult = {
      markdown,
      modality: "page",
    };
    await setLastResult(generateResult);
    abortController = null;
    return generateResult;
  }

  const userText = buildPageUserMessage(payload);
  const result = await createCompletion(
    settings,
    [buildUserMessage(userText)],
    {
      stream: true,
      signal: abortController.signal,
      onDelta,
      systemPrompt: SYSTEM_PROMPT_PAGE,
    },
  );

  const generateResult: GenerateResult = {
    markdown: result.content,
    reasoning: result.reasoning,
    modality: "page",
    usage: result.usage,
  };
  await setLastResult(generateResult);
  abortController = null;
  return generateResult;
}

export async function generateFromImage(
  payload: ImageCapturePayload,
  onDelta?: (text: string) => void,
  onStatus?: (message: string) => void,
): Promise<GenerateResult> {
  const settings = await getSettings();
  abortController = new AbortController();

  const regenerate = payload.source === "context_menu";
  const parts: OpenRouterContentPart[] = [
    {
      type: "text",
      text: regenerate
        ? buildImageRegenerateUserMessage(payload)
        : buildImageScreenshotUserMessage(payload),
    },
    { type: "image_url", image_url: { url: payload.dataUrl } },
  ];

  onStatus?.(
    regenerate
      ? "Writing image regeneration prompt…"
      : "Analyzing UI screenshot…",
  );

  const result = await createCompletion(settings, [buildUserMessage(parts)], {
    stream: true,
    signal: abortController.signal,
    onDelta,
    onStatus,
    disableReasoning: true,
    maxTokens: Math.max(settings.maxTokens, 4096),
    systemPrompt: regenerate
      ? SYSTEM_PROMPT_IMAGE_REGENERATE
      : SYSTEM_PROMPT_IMAGE_SCREENSHOT,
  });

  const generateResult: GenerateResult = {
    markdown: regenerate
      ? polishRegenerateMarkdown(result.content)
      : polishImageMarkdown(result.content),
    reasoning: result.reasoning,
    modality: "image",
    usage: result.usage,
  };
  await setLastResult(generateResult);
  abortController = null;
  return generateResult;
}

function buildVideoApiParts(
  capture: VideoFrameCaptureResult,
  frameLimit: number,
): OpenRouterContentPart[] {
  const frames = subsampleEvenly(capture.frames, frameLimit);
  const times = subsampleEvenly(capture.frameTimesSec, frameLimit);

  const meta: VideoCapturePayload = {
    dataUrl: "",
    durationMs: Math.round(capture.durationSec * 1000),
    byteSize: 0,
    platform: capture.platform,
    pageUrl: capture.pageUrl,
    title: capture.title,
    description: capture.description,
  };

  return [
    {
      type: "text",
      text: buildVideoFramesUserMessage(
        meta,
        frames.length,
        capture.sampleFps,
        times,
        capture.durationSec,
      ),
    },
    ...frames.map(
      (url) =>
        ({
          type: "image_url",
          image_url: { url },
        }) satisfies OpenRouterContentPart,
    ),
  ];
}

async function runVideoFrameCompletion(
  settings: Awaited<ReturnType<typeof getSettings>>,
  capture: VideoFrameCaptureResult,
  frameLimit: number,
  onDelta?: (text: string) => void,
  onStatus?: (message: string) => void,
): Promise<CompletionResult> {
  const parts = buildVideoApiParts(capture, frameLimit);
  return createCompletion(settings, [buildUserMessage(parts)], {
    stream: true,
    signal: abortController?.signal,
    onDelta,
    onStatus,
    disableReasoning: true,
    maxTokens: Math.max(settings.maxTokens, 4096),
    systemPrompt: SYSTEM_PROMPT_VIDEO_REGENERATE,
  });
}

export async function generateFromVideoFrames(
  capture: VideoFrameCaptureResult,
  onDelta?: (text: string) => void,
  onStatus?: (message: string) => void,
): Promise<GenerateResult> {
  const settings = await getSettings();
  abortController = new AbortController();

  onStatus?.(
    `Analyzing ${Math.min(capture.frames.length, MAX_FRAMES_TO_API)} frames…`,
  );

  let result;
  try {
    result = await runVideoFrameCompletion(
      settings,
      capture,
      MAX_FRAMES_TO_API,
      onDelta,
      onStatus,
    );
  } catch (e) {
    if (
      isProviderReturnedError(e) &&
      capture.frames.length > 4
    ) {
      onStatus?.("Provider error — retrying with 4 frames…");
      result = await runVideoFrameCompletion(
        settings,
        capture,
        4,
        onDelta,
        onStatus,
      );
    } else {
      throw e;
    }
  }

  const generateResult: GenerateResult = {
    markdown: polishVideoRegenerateMarkdown(result.content),
    reasoning: result.reasoning,
    modality: "video",
    usage: result.usage,
  };
  await setLastResult(generateResult);
  abortController = null;
  return generateResult;
}

/** @deprecated tab recording removed */
export async function generateFromVideo(
  payload: VideoCapturePayload,
  onDelta?: (text: string) => void,
  onStatus?: (message: string) => void,
  tabId?: number,
): Promise<GenerateResult> {
  if (!tabId) {
    throw new Error("Video generation requires an active tab.");
  }
  const settings = await getSettings();
  onStatus?.("Capturing frames from video…");
  const capture = await captureVideoFramesFromTab(tabId, settings, onStatus);
  return generateFromVideoFrames(capture, onDelta, onStatus);
}

export async function generateFromVideoRecord(
  record: VideoRecordResult,
  onDelta?: (text: string) => void,
): Promise<GenerateResult> {
  const payload = await prepareVideoForApi(record);
  return generateFromVideo(payload, onDelta);
}

export async function generateForModality(
  modality: CaptureModality,
  tabId: number,
  captureFns: {
    page: (tabId: number) => Promise<PageCapturePayload>;
    image: (tabId: number, windowId: number) => Promise<ImageCapturePayload>;
    video: (
      tabId: number,
      onProgress?: (message: string) => void,
    ) => Promise<VideoFrameCaptureResult>;
  },
  onDelta?: (text: string) => void,
  onStatus?: (message: string) => void,
): Promise<GenerateResult> {
  switch (modality) {
    case "page": {
      const payload = await captureFns.page(tabId);
      return generateFromPage(payload, onDelta);
    }
    case "image": {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.windowId) throw new Error("Tab has no window");
      onStatus?.("Capturing visible tab screenshot…");
      const payload = await captureFns.image(tabId, tab.windowId);
      payload.pageUrl = tab.url;
      return generateFromImage(payload, onDelta, onStatus);
    }
    case "video": {
      onStatus?.("Capturing frames from video…");
      const capture = await captureFns.video(tabId, onStatus);
      return generateFromVideoFrames(capture, onDelta, onStatus);
    }
    default:
      throw new Error(`Unknown modality: ${modality}`);
  }
}
