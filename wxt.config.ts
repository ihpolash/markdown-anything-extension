import { defineConfig } from "wxt";

export default defineConfig({
  // Load this folder in chrome://extensions (not the repo root)
  outDir: "dist",
  modules: ["@wxt-dev/module-react"],
  manifest: {
    icons: {
      16: "/icon-16.png",
      32: "/icon-32.png",
      48: "/icon-48.png",
      128: "/icon-128.png",
    },
    name: "Markdown Anything",
    description:
      "Convert pages, images, and Shorts/Reels/TikTok into AI-ready prompts via OpenRouter.",
    permissions: ["storage", "activeTab", "scripting", "contextMenus"],
    host_permissions: [
      "https://openrouter.ai/*",
      "https://www.youtube.com/*",
      "https://youtube.com/*",
      "https://youtu.be/*",
      "https://www.tiktok.com/*",
      "https://tiktok.com/*",
      "https://www.instagram.com/*",
      "https://instagram.com/*",
      "https://www.facebook.com/*",
      "https://facebook.com/*",
      "https://*.googlevideo.com/*",
      "https://*.fbcdn.net/*",
      "https://*.cdninstagram.com/*",
    ],
    commands: {
      "convert-page": {
        suggested_key: {
          default: "Ctrl+Shift+M",
          mac: "Command+Shift+M",
        },
        description: "Convert current page to markdown prompt",
      },
    },
    options_ui: {
      page: "options.html",
      open_in_tab: true,
    },
  },
});
