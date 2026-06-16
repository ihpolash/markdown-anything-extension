import { VIDEO_FRAME_MAX_WIDTH, VIDEO_FRAME_SEEK_MS } from "../shared/constants";
import {
  detectShortVideoPlatform,
  type ShortVideoPlatform,
  type VideoPrepareResult,
} from "../shared/site-video";

let cachedVideo: HTMLVideoElement | null = null;

export function computeFramePlan(
  durationSec: number,
  minFrames: number,
  maxFrames: number,
): { frameCount: number; frameTimesSec: number[]; sampleFps: number } {
  const count = Math.min(maxFrames, Math.max(minFrames, 12));
  const frameTimesSec: number[] = [];
  for (let i = 0; i < count; i++) {
    const t =
      count === 1 ? 0 : (durationSec * i) / (count - 1);
    frameTimesSec.push(
      Math.round(Math.min(t, Math.max(0, durationSec - 0.05)) * 100) / 100,
    );
  }
  const sampleFps =
    durationSec > 0 && count > 1
      ? Math.round(((count - 1) / durationSec) * 10) / 10
      : count;
  return { frameCount: count, frameTimesSec, sampleFps };
}

export async function prepareVideoCapture(
  maxSeconds: number,
  minFrames: number,
  maxFrames: number,
): Promise<VideoPrepareResult> {
  const pageUrl = location.href;
  const platform = detectShortVideoPlatform(pageUrl);
  const title = readMeta("og:title") || document.title || "Untitled";
  const description =
    readMeta("og:description") || readMeta("description") || "";

  const video = await resolveVideoElement(platform);
  cachedVideo = video;

  if (video.readyState < 2) {
    try {
      await video.play();
    } catch {
      /* may already be playing */
    }
    await waitForVideoReady(video, 6000);
  }

  const duration = Math.min(
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : maxSeconds,
    maxSeconds,
  );

  if (duration > maxSeconds + 10) {
    throw new Error(
      `Video is ~${Math.round(duration)}s. Raise max length in Settings (up to ${maxSeconds}s).`,
    );
  }

  const plan = computeFramePlan(duration, minFrames, maxFrames);

  return {
    platform: platform === "unknown" ? guessPlatform(pageUrl) : platform,
    pageUrl,
    title,
    description,
    durationSec: duration,
    frameCount: plan.frameCount,
    frameTimesSec: plan.frameTimesSec,
    sampleFps: plan.sampleFps,
  };
}

export async function captureFrameAtTime(timeSec: number): Promise<string> {
  const video = cachedVideo ?? (await resolveVideoElement("unknown"));
  video.currentTime = Math.min(
    timeSec,
    Math.max(0, (video.duration || timeSec) - 0.05),
  );
  await waitForSeeked(video, VIDEO_FRAME_SEEK_MS);
  return captureVideoFrameJpeg(video);
}

export function clearVideoCaptureCache(): void {
  cachedVideo = null;
}

async function resolveVideoElement(
  platform: ShortVideoPlatform,
): Promise<HTMLVideoElement> {
  if (platform === "youtube") {
    const selectors = [
      "ytd-shorts video",
      "ytd-reel-video-renderer video",
      "#shorts-player video",
      "video.html5-main-video",
      "video",
    ];
    for (let attempt = 0; attempt < 16; attempt++) {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el instanceof HTMLVideoElement && (el.readyState >= 1 || el.src)) {
          return el;
        }
      }
      await sleep(150);
    }
  } else {
    const el = document.querySelector("video");
    if (el instanceof HTMLVideoElement) return el;
  }
  throw new Error("No video player found. Play the video briefly, then retry.");
}

function guessPlatform(url: string): ShortVideoPlatform {
  const lower = url.toLowerCase();
  if (lower.includes("youtube")) return "youtube";
  if (lower.includes("tiktok")) return "tiktok";
  if (lower.includes("instagram")) return "instagram";
  if (lower.includes("facebook") || lower.includes("fb.")) return "facebook";
  return "unknown";
}

function readMeta(name: string): string {
  const el =
    document.querySelector(`meta[property="${name}"]`) ||
    document.querySelector(`meta[name="${name}"]`);
  return el?.getAttribute("content")?.trim() ?? "";
}

async function waitForVideoReady(
  video: HTMLVideoElement,
  timeoutMs: number,
): Promise<void> {
  if (video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(
      () =>
        reject(new Error("Video did not load. Press play on the video, then retry.")),
      timeoutMs,
    );
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.addEventListener("loadeddata", done, { once: true });
    video.addEventListener("canplay", done, { once: true });
  });
}

function waitForSeeked(
  video: HTMLVideoElement,
  timeoutMs: number,
): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    if (!video.seeking) {
      window.setTimeout(done, 50);
      return;
    }
    video.addEventListener("seeked", done, { once: true });
  });
}

function captureVideoFrameJpeg(video: HTMLVideoElement): string {
  const scale =
    video.videoWidth > VIDEO_FRAME_MAX_WIDTH
      ? VIDEO_FRAME_MAX_WIDTH / video.videoWidth
      : 1;
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.72);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
