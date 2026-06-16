import type {
  CaptureModality,
  GenerateResult,
  ImageCapturePayload,
  PageCapturePayload,
  VideoCapturePayload,
} from "./types";

export type BackgroundRequest =
  | { type: "GET_SETTINGS" }
  | { type: "SAVE_SETTINGS"; settings: Partial<import("./types").UserSettings> }
  | { type: "TEST_CONNECTION" }
  | { type: "GENERATE"; modality: CaptureModality; tabId: number }
  | { type: "GENERATE_CONTEXT_IMAGE"; srcUrl: string; tabId: number }
  | { type: "CAPTURE_IMAGE_TAB"; tabId: number }
  | { type: "START_VIDEO_RECORD"; tabId: number }
  | { type: "STOP_VIDEO_RECORD" }
  | { type: "CANCEL_GENERATE" }
  | { type: "GET_LAST_RESULT" }
  | { type: "GET_MODALITY_RESULTS" }
  | { type: "CLEAR_LAST_RESULT" }
  | { type: "CLEAR_RESULT"; modality: CaptureModality }
  | {
      type: "GENERATE_FROM_IMAGE";
      payload: ImageCapturePayload;
      tabId?: number;
    }
  | {
      type: "GENERATE_FROM_PAGE";
      payload: PageCapturePayload;
      tabId?: number;
    }
  | {
      type: "GENERATE_FROM_VIDEO";
      payload: VideoCapturePayload;
      tabId?: number;
    }
  | { type: "SAVE_RESULT"; result: GenerateResult };

export type BackgroundResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type StreamEvent =
  | { type: "stream_delta"; delta: string }
  | { type: "stream_status"; message: string }
  | { type: "stream_done"; result: GenerateResult }
  | { type: "stream_error"; error: string };

export type ContentRequest =
  | { type: "PING" }
  | { type: "EXTRACT_PAGE" }
  | { type: "CAPTURE_CONTEXT_IMAGE"; srcUrl: string }
  | { type: "EXTRACT_SITE_VIDEO"; maxSeconds: number; maxBytes: number }
  | {
      type: "PREPARE_VIDEO_CAPTURE";
      maxSeconds: number;
      minFrames: number;
      maxFrames: number;
    }
  | { type: "CAPTURE_VIDEO_FRAME_AT"; timeSec: number };

export type ContentResponse<T = unknown> = BackgroundResponse<T>;

export interface VideoCaptureOptions {
  maxSeconds: number;
  maxBytes: number;
  videoMaxWidth: number;
  videoMaxFps: number;
  videoBitrate: number;
  includeAudio: boolean;
}

export type OffscreenRequest =
  | {
      type: "START_RECORD";
      streamId: string;
      options: VideoCaptureOptions;
    }
  | { type: "STOP_RECORD" }
  | { type: "CANCEL_RECORD" };

export type OffscreenResponse<T = unknown> = BackgroundResponse<T>;

/** Small handle — blob stays in IndexedDB until the API call */
export interface VideoRecordResult {
  captureId: string;
  durationMs: number;
  byteSize: number;
  mimeType: string;
}

export const POPUP_PORT_NAME = "markdown-anything-popup";
