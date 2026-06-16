# Load this extension in Chrome

**Do not** select this project root folder in `chrome://extensions` — there is no `manifest.json` here.

1. Build the extension:

   ```bash
   npm install
   npm run build
   ```

2. In Chrome, open `chrome://extensions` → enable **Developer mode** → **Load unpacked**.

3. Select this folder:

   **`dist/chrome-mv3`**

   Full path example:

   `/Users/you/CodeRed/chrome-extensions/markdown-anything/dist/chrome-mv3`

For development with auto-rebuild, run `npm run dev` and load the same `dist/chrome-mv3` folder.
