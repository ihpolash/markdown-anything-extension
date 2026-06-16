export const OPENROUTER_API_URL =
  "https://openrouter.ai/api/v1/chat/completions";

export const DEFAULT_MODEL =
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";

export const APP_TITLE = "Markdown Anything";

export const DEFAULT_MAX_VIDEO_SECONDS = 180;
export const MIN_VIDEO_SECONDS = 5;
export const MAX_VIDEO_SECONDS = 300;

export const DEFAULT_JPEG_QUALITY = 0.85;
export const DEFAULT_MAX_IMAGE_WIDTH = 1280;

/** Skip resize if capture data URL is under this (bytes) */
export const MAX_IMAGE_PAYLOAD_BYTES = 4 * 1024 * 1024;

/** OpenRouter multimodal request timeout (ms) */
export const API_REQUEST_TIMEOUT_MS = 180_000;

export const DEFAULT_MAX_TOKENS = 4096;

/** Stop recording when raw WebM exceeds this (keeps RAM and API payload down) */
export const MAX_VIDEO_RECORD_BYTES = 8 * 1024 * 1024;

/** Reject base64 video payloads above this (bytes) before API call */
export const MAX_VIDEO_PAYLOAD_BYTES = 10 * 1024 * 1024;

/** Sample shorts by capturing JPEG frames at this rate (Settings → Frame sample FPS) */
export const DEFAULT_VIDEO_SAMPLE_FPS = 2;
export const MIN_VIDEO_SAMPLE_FPS = 0.5;
export const MAX_VIDEO_SAMPLE_FPS = 5;
/** Frames captured on the page (evenly spaced) */
export const MIN_VIDEO_FRAMES = 8;
export const MAX_VIDEO_FRAMES = 8;
/** Max frames sent to OpenRouter (provider limit ~6–8 images) */
export const MAX_FRAMES_TO_API = 6;
/** Per-frame seek timeout (ms) */
export const VIDEO_FRAME_SEEK_MS = 1200;
/** Smaller frames = fewer provider / payload errors */
export const VIDEO_FRAME_MAX_WIDTH = 512;

/** Lighter tab capture defaults (vision-only; audio off by default) */
export const DEFAULT_VIDEO_MAX_WIDTH = 960;
export const DEFAULT_VIDEO_MAX_FPS = 10;
export const DEFAULT_VIDEO_BITRATE = 400_000;
export const DEFAULT_VIDEO_INCLUDE_AUDIO = false;

export const MAX_OUTBOUND_LINKS = 30;

export const STORAGE_KEYS = {
  settings: "settings",
  /** @deprecated use lastResultsByModality */
  lastResult: "lastResult",
  lastResultsByModality: "lastResultsByModality",
} as const;

/** Set by context menu before opening popup; consumed on popup mount */
export const PENDING_CONTEXT_IMAGE_KEY = "pendingContextImage";

export interface PendingContextImage {
  srcUrl: string;
  tabId: number;
}
