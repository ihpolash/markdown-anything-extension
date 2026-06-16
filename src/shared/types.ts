import type { PageCaptureStruct } from "./page-capture-struct";
import { DEFAULT_VIDEO_SAMPLE_FPS } from "./constants";

export type CaptureModality = "page" | "image" | "video" | "file";

export interface UserSettings {
  apiKey: string;
  model: string;
  maxVideoSeconds: number;
  reasoningEnabled: boolean;
  jpegQuality: number;
  maxImageWidth: number;
  maxTokens: number;
  /** Frames sampled per second of video for regeneration prompts */
  videoSampleFps: number;
  /** @deprecated legacy storage field */
  videoMaxWidth?: number;
  videoMaxFps?: number;
  videoBitrate?: number;
  videoIncludeAudio?: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  apiKey: "",
  model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  maxVideoSeconds: 180,
  reasoningEnabled: true,
  jpegQuality: 0.85,
  maxImageWidth: 2048,
  maxTokens: 4096,
  videoSampleFps: DEFAULT_VIDEO_SAMPLE_FPS,
};

export type PageKind = "webapp" | "article";

export interface PageCapturePayload {
  url: string;
  title: string;
  metaDescription: string;
  mainTextMarkdown: string;
  headingsOutline: string[];
  outboundLinks: { text: string; href: string }[];
  usedFallback: boolean;
  pageKind: PageKind;
  uiOutline: string;
  captureStruct: PageCaptureStruct;
}

export interface ImageCapturePayload {
  dataUrl: string;
  source: "visible_tab" | "context_menu";
  pageUrl?: string;
}

export interface VideoCapturePayload {
  dataUrl: string;
  durationMs: number;
  byteSize: number;
  captureId?: string;
  platform?: string;
  pageUrl?: string;
  title?: string;
  description?: string;
}

export interface GenerateResult {
  markdown: string;
  reasoning?: string;
  modality: CaptureModality;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export type OpenRouterContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } };
