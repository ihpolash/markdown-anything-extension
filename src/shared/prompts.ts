import type {
  ImageCapturePayload,
  PageCapturePayload,
  VideoCapturePayload,
} from "./types";
import { MAX_OUTBOUND_LINKS } from "./constants";

/** Video / legacy media (not used for image UI path) */
export const SYSTEM_PROMPT_MEDIA = `You are Markdown Anything, an expert at turning captured visual media into structured markdown for AI tools.

Always respond in markdown with exactly these sections (use these headings):

# Source

## Summary

## Structure

## Content

## Assets & links

## AI recreation prompt

## Constraints & unknowns`;

/** Articles / blogs: AI-generated replication-oriented markdown */
export const SYSTEM_PROMPT_PAGE = `You produce **frontend replication markdown** for static/article web pages.

NEVER paste or repeat the raw input capture in your output.
NEVER describe the page as a screenshot.

Output these sections with real, synthesized content:

# Frontend replication spec

## Source

## Page overview

## Frontend layout

## Component tree

## Design system notes

## Navigation & routes

## Interactive elements

## Content sample

## HTML skeleton

## CSS layout hints

## AI build prompt

## Constraints & unknowns`;

export const SYSTEM_PROMPT_PAGE_ENHANCE = `You refine an existing **frontend replication spec** markdown document.

Rules:
- Keep all existing sections and improve them.
- Add missing detail to Design system, HTML skeleton, and CSS hints.
- Do NOT paste raw DOM capture or email/list dumps.
- Do NOT replace the document with a copy of input data.
- Return the full updated markdown document only.`;

export function buildPageUserMessage(payload: PageCapturePayload): string {
  const links = payload.outboundLinks
    .slice(0, 15)
    .map((l) => `- ${l.text || "(link)"}: ${l.href}`)
    .join("\n");

  const headings = payload.headingsOutline.slice(0, 15).join("\n");

  return `Create frontend replication markdown for this article-style page.

URL: ${payload.url}
Title: ${payload.title}

Headings:
${headings || "(none)"}

Content excerpt:
${payload.mainTextMarkdown.slice(0, 12000)}

Links sample:
${links || "(none)"}`;
}

export function buildPageEnhanceMessage(
  specMarkdown: string,
): string {
  return `Refine this frontend replication spec (improve design tokens, HTML, CSS, and AI build prompt). Return the complete document.\n\n${specMarkdown}`;
}

/** Right-clicked image — regeneration prompt for image models only */
export const SYSTEM_PROMPT_IMAGE_REGENERATE = `You create **image regeneration prompts** for AI image tools (Midjourney, DALL-E, Stable Diffusion, Flux, Ideogram).

The user attached one image. Describe what you see so another model can recreate a similar picture.

FORBIDDEN: UI/UX specs, HTML, CSS, React, Tailwind, components, app chrome, Gmail, inbox, reading pane, "build a mock", code.

Use these headings only:

# Image regeneration prompt

## Scene

## Prompt

## Optional

Rules:
- ## Scene: 1–2 sentences (subject, setting, mood).
- ## Prompt: one fenced code block with language \`text\` containing a single dense paragraph (80–200 words): subject, pose, clothing, environment, lighting, colors, camera angle, lens/depth of field, style (e.g. photorealistic). Imperative, descriptive, ready to paste into an image generator.
- ## Optional: bullets for aspect ratio, style tags, short negative prompt.
- Under 50 lines total. The \`text\` block is the main deliverable.`;

export function buildImageRegenerateUserMessage(
  payload: ImageCapturePayload,
): string {
  const url = payload.pageUrl?.trim() ?? "";
  return `Write an **image regeneration prompt** for the attached picture only.

Where it was found (metadata — do not spec software UI): ${url || "unknown"}

Do not output UI build instructions. Output only what is needed to regenerate this image visually.`;
}

/** Full-tab / visible screenshot — UI replication only */
export const SYSTEM_PROMPT_IMAGE_SCREENSHOT = `You write concise **UI build prompts** from screenshots for Cursor, v0, and React developers.

Rules:
- Output markdown only. No preamble.
- Use the exact section headings listed below — copy them verbatim, with no parentheses or instructions in the heading text.
- Describe **only UI that is visible in the image pixels**. If sidebar, header, or lists are cropped out or not shown, do not invent them.
- No photographic language (no bokeh, golden hour, cinematic, depth of field).
- No image-generator prompts. The final section must ask for **coded UI** (HTML/CSS/React).
- Keep the whole document under 120 lines. Prefer tables and short bullets over prose.
- Put the copy-paste agent prompt inside a fenced code block labeled \`text\`.

Required sections:

# UI build prompt

## Context

## What to build

## Layout

## Components

## Design tokens

## UI copy

## HTML skeleton

## CSS hints

## Prompt for Cursor / v0

## Constraints`;

export function buildImageScreenshotUserMessage(
  payload: ImageCapturePayload,
): string {
  const url = payload.pageUrl?.trim() ?? "";
  let host = "";
  try {
    if (url) host = new URL(url).hostname;
  } catch {
    host = "";
  }

  return `This image is a **UI screenshot** (visible tab capture).

Page URL: ${url || "(none)"}
Hostname: ${host || "(none)"}

Document only interface elements visible in the image.
End with a single fenced \`\`\`text block containing a ready-to-paste Cursor/v0 prompt (React + Tailwind, mock data).`;
}

export const SYSTEM_PROMPT_VIDEO_REGENERATE = `You create **video regeneration prompts** for AI video tools (Sora, Runway, Kling, Pika, Luma).

The user attached frames from one short video (or a video file). Describe what happens so another model can recreate a similar clip.

FORBIDDEN: UI/UX specs, HTML, CSS, React, tab recording instructions, "build an app".

Use these headings only:

# Video regeneration prompt

## Scene

## Storyboard

## Prompt

## Optional

Rules:
- ## Scene: 1–2 sentences (setting, subject, mood).
- ## Storyboard: 3–6 bullets, chronological (beat per ~5–10s).
- ## Prompt: one fenced \`text\` block — single dense paragraph (80–220 words): subject, actions, camera moves, lighting, style, pacing. Ready to paste into a video generator.
- ## Optional: duration hint, aspect ratio (9:16 for shorts), style tags, negative prompt.
- Under 70 lines. The \`text\` block is the main deliverable.`;

export function buildVideoRegenerateUserMessage(
  payload: VideoCapturePayload,
): string {
  const platform = payload.platform ?? "short video";
  const title = payload.title ?? "";
  const desc = payload.description ?? "";
  const url = payload.pageUrl ?? "";

  return `Write a **video regeneration prompt** for the attached clip only.

Platform: ${platform}
Page URL: ${url || "(none)"}
Title: ${title || "(none)"}
Description: ${desc || "(none)"}

Describe motion, subjects, dialogue/text on screen, and camera work. Output only what is needed to regenerate this video — not software UI specs.`;
}

export function buildVideoFramesUserMessage(
  payload: VideoCapturePayload,
  frameCount: number,
  sampleFps: number,
  frameTimesSec: number[],
  durationSec: number,
): string {
  const base = buildVideoRegenerateUserMessage(payload);
  const times =
    frameTimesSec.length > 0
      ? frameTimesSec.map((t) => `${t}s`).join(", ")
      : "evenly spaced";

  return `${base}

Capture method: **${frameCount} JPEG frames** evenly sampled across the full ${durationSec.toFixed(1)}s clip.
Frame timestamps: ${times} (chronological, first → last — use gaps between frames to infer motion and story beats).

Infer the full narrative from all frames. Output a **video regeneration prompt** for Sora/Runway/Kling — not UI code.`;
}

export function polishVideoRegenerateMarkdown(markdown: string): string {
  let md = markdown.trim();
  md = md.replace(/^##\s+([^(\n]+)\s*\([^)]*\)\s*$/gm, (_, title: string) =>
    `## ${title.trim()}`,
  );
  if (!/^#\s*Video regeneration prompt/im.test(md)) {
    md = `# Video regeneration prompt\n\n${md}`;
  }
  return md;
}

/** Keep regeneration output focused; drop accidental UI sections */
export function polishRegenerateMarkdown(markdown: string): string {
  let md = markdown.trim();
  md = md.replace(/^##\s+([^(\n]+)\s*\([^)]*\)\s*$/gm, (_, title: string) =>
    `## ${title.trim()}`,
  );
  if (!/^#\s*Image regeneration prompt/im.test(md)) {
    md = `# Image regeneration prompt\n\n${md}`;
  }
  return md;
}

/** Strip leaked template text from UI screenshot output */
export function polishImageMarkdown(markdown: string): string {
  let md = markdown.trim();
  md = md.replace(/^##\s+([^(\n]+)\s*\([^)]*\)\s*$/gm, (_, title: string) =>
    `## ${title.trim()}`,
  );
  md = md.replace(/^#\s*Frontend\s*replication\s*spec\s*$/im, "# UI build prompt");
  md = md.replace(/^##\s*AI\s*build\s*prompt\s*$/im, "## Prompt for Cursor / v0");
  return md;
}
