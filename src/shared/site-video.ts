export type ShortVideoPlatform =
  | "youtube"
  | "tiktok"
  | "instagram"
  | "facebook"
  | "unknown";

export interface SiteVideoExtractResult {
  platform: ShortVideoPlatform;
  pageUrl: string;
  title: string;
  description: string;
  durationSec: number | null;
  /** base64 data URL ready for OpenRouter video_url */
  videoDataUrl: string;
  byteSize: number;
  mimeType: string;
}

export interface VideoPrepareResult {
  platform: ShortVideoPlatform;
  pageUrl: string;
  title: string;
  description: string;
  durationSec: number;
  frameCount: number;
  frameTimesSec: number[];
  sampleFps: number;
}

/** Metadata + sampled frames (no full video upload) */
export interface VideoFrameCaptureResult {
  platform: ShortVideoPlatform;
  pageUrl: string;
  title: string;
  description: string;
  durationSec: number;
  sampleFps: number;
  frameTimesSec: number[];
  frames: string[];
}

export function detectShortVideoPlatform(url: string): ShortVideoPlatform {
  const lower = url.toLowerCase();
  if (
    lower.includes("youtube.com/shorts") ||
    lower.includes("youtu.be/") ||
    (lower.includes("youtube.com") && lower.includes("shorts"))
  ) {
    return "youtube";
  }
  if (lower.includes("tiktok.com")) return "tiktok";
  if (
    lower.includes("instagram.com/reel") ||
    lower.includes("instagram.com/reels")
  ) {
    return "instagram";
  }
  if (
    lower.includes("facebook.com/reel") ||
    lower.includes("fb.watch") ||
    lower.includes("/reel/")
  ) {
    return "facebook";
  }
  return "unknown";
}

export function isLikelyShortVideoPage(url: string | undefined): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (detectShortVideoPlatform(url) !== "unknown") return true;
  if (lower.includes("youtube.com/watch")) return true;
  return false;
}

export function platformLabel(platform: ShortVideoPlatform): string {
  switch (platform) {
    case "youtube":
      return "YouTube Shorts";
    case "tiktok":
      return "TikTok";
    case "instagram":
      return "Instagram Reels";
    case "facebook":
      return "Facebook Reels";
    default:
      return "Short video";
  }
}
