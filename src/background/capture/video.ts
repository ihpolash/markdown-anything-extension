import {
  MAX_VIDEO_PAYLOAD_BYTES,
  MAX_VIDEO_RECORD_BYTES,
} from "../../shared/constants";
import type { OffscreenRequest, VideoRecordResult } from "../../shared/messages";
import {
  deleteVideoCapture,
  getVideoBlob,
  pruneVideoCaptures,
} from "../../shared/video-store";
import type { UserSettings, VideoCapturePayload } from "../../shared/types";
import { blobToDataUrl } from "../../utils/video-encode";

const OFFSCREEN_URL = chrome.runtime.getURL("/offscreen.html");
const OFFSCREEN_REASON = "USER_MEDIA" as const;

let recordingTabId: number | null = null;
let activeCaptureId: string | null = null;

export async function ensureOffscreenDocument(): Promise<void> {
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [OFFSCREEN_REASON],
    justification: "Record tab video for markdown conversion",
  });
}

export async function closeOffscreenDocument(): Promise<void> {
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existing.length === 0) return;
  await chrome.offscreen.closeDocument();
}

async function sendToOffscreen<T>(message: OffscreenRequest): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

export async function startTabRecording(
  tabId: number,
  settings: UserSettings,
): Promise<void> {
  recordingTabId = tabId;
  await pruneVideoCaptures();
  await ensureOffscreenDocument();

  const streamId = await new Promise<string>((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
      if (chrome.runtime.lastError || !id) {
        reject(new Error(chrome.runtime.lastError?.message ?? "tabCapture failed"));
        return;
      }
      resolve(id);
    });
  });

  const response = await sendToOffscreen<{ ok: boolean; error?: string }>({
    type: "START_RECORD",
    streamId,
    options: {
      maxSeconds: settings.maxVideoSeconds,
      maxBytes: MAX_VIDEO_RECORD_BYTES,
      videoMaxWidth: settings.videoMaxWidth,
      videoMaxFps: settings.videoMaxFps,
      videoBitrate: settings.videoBitrate,
      includeAudio: settings.videoIncludeAudio,
    },
  });

  if (!response?.ok) {
    throw new Error(response?.error ?? "Failed to start recording");
  }
}

export async function stopTabRecording(): Promise<VideoRecordResult> {
  const response = await sendToOffscreen<{
    ok: boolean;
    data?: VideoRecordResult;
    error?: string;
  }>({ type: "STOP_RECORD" });

  recordingTabId = null;
  await closeOffscreenDocument();

  if (!response?.ok || !response.data) {
    throw new Error(response?.error ?? "Failed to stop recording");
  }

  const { byteSize, captureId } = response.data;
  activeCaptureId = captureId;

  if (byteSize > MAX_VIDEO_PAYLOAD_BYTES) {
    await deleteVideoCapture(captureId);
    activeCaptureId = null;
    throw new Error(
      `Recording is too large (${(byteSize / 1024 / 1024).toFixed(1)} MB). Record a shorter clip or lower quality in Settings.`,
    );
  }

  return response.data;
}

/** Load blob from IDB, encode once for API, then free storage */
export async function prepareVideoForApi(
  record: VideoRecordResult,
): Promise<VideoCapturePayload> {
  const blob = await getVideoBlob(record.captureId);
  if (!blob) {
    throw new Error("Recording expired or missing. Please record again.");
  }

  try {
    const dataUrl = await blobToDataUrl(blob);
    return {
      captureId: record.captureId,
      dataUrl,
      durationMs: record.durationMs,
      byteSize: record.byteSize,
    };
  } finally {
    await deleteVideoCapture(record.captureId);
    if (activeCaptureId === record.captureId) activeCaptureId = null;
  }
}

export async function cancelTabRecording(): Promise<void> {
  try {
    await sendToOffscreen({ type: "CANCEL_RECORD" });
  } finally {
    recordingTabId = null;
    if (activeCaptureId) {
      await deleteVideoCapture(activeCaptureId).catch(() => {});
      activeCaptureId = null;
    }
    await closeOffscreenDocument();
  }
}

export function getRecordingTabId(): number | null {
  return recordingTabId;
}
