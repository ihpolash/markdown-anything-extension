# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Watch mode — rebuilds on change; load dist/chrome-mv3 in Chrome
npm run build     # Production build → dist/chrome-mv3/
npm run compile   # TypeScript type-check only (no emit)
npm run zip       # Pack extension for Chrome Web Store
```

**Chrome does not hot-reload automatically.** After `npm run build`, go to `chrome://extensions` and click the refresh icon on the extension card, then re-open the popup.

Loading the extension: `chrome://extensions` → Developer mode → Load unpacked → select **`dist/chrome-mv3`** (not the repo root — there is no manifest at root).

## Architecture

Built with [WXT](https://wxt.dev/) (Vite-based extension framework). WXT generates the manifest, handles entrypoint bundling, and provides auto-import of Chrome extension globals (`defineBackground`, `defineContentScript`).

### Extension process model

Three Chrome extension contexts communicate via message-passing:

| Context | File | Role |
|---|---|---|
| **Background service worker** | `entrypoints/background.ts` | Orchestrates everything: context menus, keyboard commands, capture, LLM API calls |
| **Content script** | `entrypoints/content.ts` | Runs in page context; extracts DOM/text, captures video frames via `<video>` element seek |
| **Popup** | `entrypoints/popup/App.tsx` | React UI; streams LLM output via a persistent `chrome.runtime.Port` |
| **Options page** | `entrypoints/options/` | Full-page settings using `SettingsForm` component |

### Message flow

**Popup → Background** (streaming): The popup opens a named `chrome.runtime.Port` (`"markdown-anything-popup"`) and sends a `GENERATE` message. The background posts back `stream_delta` / `stream_status` / `stream_done` / `stream_error` events as the LLM streams.

**Background → Content script**: Uses `chrome.tabs.sendMessage` for DOM extraction (`EXTRACT_PAGE`), video frame capture (`PREPARE_VIDEO_CAPTURE`, `CAPTURE_VIDEO_FRAME_AT`), and image loading (`CAPTURE_CONTEXT_IMAGE`).

**Non-streaming calls** (settings, test connection, results): Use `chrome.runtime.sendMessage` → `BackgroundResponse<T>` (`{ ok: true, data }` or `{ ok: false, error }`).

All message types are defined in `src/shared/messages.ts`. Payload types live in `src/shared/types.ts`.

### Capture modalities

Three capture paths, all funnel through `generateForModality()` in `src/background/generate.ts`:

- **Page**: Content script runs Readability → Turndown (HTML→MD). Detects `webapp` vs `article` page kinds. Webapps skip the text extraction and instead produce a structured landmarks/nav/controls spec from `src/shared/webapp-replication-spec.ts`.
- **Image**: `chrome.tabs.captureVisibleTab()` → JPEG resize/compress in `src/background/capture/image.ts`. Right-click context menu images are fetched via the content script using canvas.
- **Video**: Content script seeks the page's `<video>` element to evenly-spaced timestamps, capturing JPEG frames via canvas. At most `MAX_FRAMES_TO_API = 6` frames are sent to OpenRouter (provider limit). Targets YouTube Shorts, TikTok, Instagram Reels, Facebook Reels.

### LLM integration

All API calls go through `src/background/openrouter.ts` → `createCompletion()`. The default model is `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`. Reasoning (`reasoning: { enabled: true }`) is only enabled for text-only (page) requests — not for multimodal (image/video) requests due to streaming behavior.

Prompt templates and output post-processing live in `src/shared/prompts.ts`. Each modality has its own system prompt and user message builder.

### Storage

`chrome.storage.local` stores:
- `settings` — `UserSettings` (API key, model, limits)
- `lastResultsByModality` — `Partial<Record<CaptureModality, GenerateResult>>`
- `lastResult` — legacy field, kept for backwards compat

`chrome.storage.session` stores `pendingContextImage` — a one-shot value set by the context menu handler before opening the popup, consumed on popup mount.

### Shared code (`src/shared/`)

- `types.ts` — all domain types (`CaptureModality`, `UserSettings`, payload types, `GenerateResult`)
- `constants.ts` — numeric limits, storage keys, API URL
- `messages.ts` — discriminated union types for all inter-context messages
- `prompts.ts` — system prompts and user message builders for all modalities
- `storage.ts` — typed wrappers around `chrome.storage.local`
- `page-capture-struct.ts` — types for the structured landmark/nav/controls extraction
- `webapp-replication-spec.ts` — builds the webapp-mode output without calling the LLM
- `site-video.ts` — shared types for video frame capture results
