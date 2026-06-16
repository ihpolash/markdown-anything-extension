# Markdown Anything

Chrome extension that converts **web pages**, **images**, and **short tab recordings** into **AI-ready markdown prompts** using [OpenRouter](https://openrouter.ai/) and [NVIDIA Nemotron 3 Nano Omni (free)](https://openrouter.ai/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free).

## Features

- **Page** — DOM extraction via Readability + metadata (URL, title, headings, links)
- **Image** — visible tab screenshot or right-click on an image
- **Video** — record the current tab (15–60s, configurable), then generate
- Streaming responses, copy/download markdown, optional reasoning trace
- Keyboard shortcut: `Ctrl+Shift+M` (Mac: `Command+Shift+M`) to convert the current page

## Setup

> **Important:** Chrome must load the **built** folder `dist/chrome-mv3`, not this repo root.  
> Loading the root causes: *Manifest file is missing or unreadable*. See [LOAD_IN_CHROME.md](./LOAD_IN_CHROME.md).

1. Install dependencies:

   ```bash
   npm install
   ```

2. Build (or use dev mode with watch):

   ```bash
   npm run build
   # or: npm run dev
   ```

3. Open `chrome://extensions`, enable **Developer mode**, **Load unpacked**, and select:

   **`dist/chrome-mv3`**

4. Open extension **Settings** and paste your [OpenRouter API key](https://openrouter.ai/keys). Use **Test connection** to verify.

## Usage

1. Open a tab with the content you want to capture.
2. Click the extension icon.
3. Choose **Page**, **Image**, or **Video**.
4. For video: click **Record tab**, then **Stop & generate**.
5. Copy or download the generated markdown.

Context menu: right-click the page or an image for quick conversion.

## Privacy

Your API key is stored only in `chrome.storage.local` on your device. Captured text and media are sent to OpenRouter when you click Generate, using your key.

## Scripts

| Command        | Description              |
|----------------|--------------------------|
| `npm run dev`  | Watch mode + reload      |
| `npm run build`| Production build         |
| `npm run zip`  | Pack extension for store |
| `npm run compile` | Typecheck only        |

## License

ISC
