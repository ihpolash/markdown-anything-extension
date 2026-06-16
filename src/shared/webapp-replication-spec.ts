import type { PageCapturePayload } from "./types";
import type { PageCaptureStruct } from "./page-capture-struct";

/** Avoid nested backticks in template literals (breaks bundler / truncates output) */
const FENCE = "```";

function productFromUrl(url: string, title: string): string {
  if (url.includes("mail.google.com") || title.toLowerCase().includes("gmail"))
    return "Gmail";
  if (url.includes("github.com")) return "GitHub";
  if (url.includes("notion.")) return "Notion";
  return title.split(/[-–|]/)[0]?.trim() || "Web application";
}

function gmailLayoutAscii(): string {
  return (
    FENCE +
    `
+------------------------------------------------------------------+
| [≡] Logo   [  Search mail........................... ]  Account |
+----------+-------------------------------------------------------+
| Compose  | Toolbar: Select | Archive | Spam | Delete | ...      |
| Inbox *  +-------------------------------------------------------+
| Starred  | Tabs: Primary | Promotions | Social | ...             |
| ...      +-------------------------------------------------------+
| Labels   | EmailRow: [ ] Star | Sender | Subject | Date | Snip  |
| ...      | EmailRow: ...                                         |
|          | Pagination: Newer / Older                             |
+----------+-------------------------------------------------------+
| (optional right side panel)                                        |
+------------------------------------------------------------------+
` +
    FENCE
  );
}

function genericAppLayoutAscii(): string {
  return (
    FENCE +
    `
+------------------------------------------------------------------+
| Global header (logo, search, actions, account)                      |
+----------+-------------------------------------------------------+
| Sidebar  | Main toolbar + tabs/filters                           |
| nav      +-------------------------------------------------------+
| links    | Primary content (list, grid, or canvas)               |
|          |                                                       |
+----------+-------------------------------------------------------+
` +
    FENCE
  );
}

function buildComponentTree(
  product: string,
  struct: PageCaptureStruct,
): string {
  const lines = [
    "- **AppShell**",
    "  - **GlobalHeader** (role=banner)",
    "    - MenuButton",
    "    - Logo / product title",
    "    - **SearchBar** (role=search)",
    "    - HeaderActions (help, settings, upgrade, account)",
  ];

  if (product === "Gmail") {
    lines.push(
      "  - **AppBody** (horizontal split)",
      "    - **SidebarNav** (role=navigation)",
      "      - ComposeButton (primary CTA)",
      "      - NavSection: Mail (Inbox, Starred, Snoozed, Sent, Drafts, …)",
      "      - NavSection: Categories (Primary, Promotions, Social, …)",
      "      - NavSection: Labels (user labels)",
      "    - **MainPanel** (role=main)",
      "      - **ListToolbar** (select, bulk actions, refresh, density)",
      "      - **CategoryTabs** (Primary / Promotions / …)",
      "      - **EmailList**",
      "        - **EmailRow** × N",
      "          - Checkbox",
      "          - StarToggle",
      "          - Sender",
      "          - Subject + snippet",
      "          - Date",
      "          - AttachmentIndicator (optional)",
      "      - **Pagination**",
      "    - **SidePanel** (role=complementary, optional)",
    );
  } else {
    lines.push(
      "  - **AppBody**",
      "    - **SidebarNav** (role=navigation)",
      ...struct.navItems.slice(0, 8).map((n) => `      - NavItem: ${n.text}`),
      "    - **MainPanel** (role=main)",
      "      - Toolbar / filters",
      "      - **ContentList** or **ContentCanvas**",
      "        - **ListRow** × N (see row pattern below)",
    );
  }

  return lines.join("\n");
}

function buildHtmlSkeleton(product: string, struct: PageCaptureStruct): string {
  const navLis = struct.navItems
    .slice(0, 12)
    .map((n) => `        <li><a href="${n.href}">${escapeHtml(n.text)}</a></li>`)
    .join("\n");

  if (product === "Gmail") {
    return (
      FENCE +
      "html\n" +
      `<div class="gmail-app" data-app="gmail-inbox">
  <header class="gmail-header" role="banner">
    <button type="button" aria-label="Main menu">☰</button>
    <a class="gmail-logo" href="/mail">Gmail</a>
    <form class="gmail-search" role="search">
      <input type="search" name="q" placeholder="Search mail" aria-label="Search mail" />
    </form>
    <nav class="gmail-header-actions" aria-label="Account and settings"></nav>
  </header>
  <div class="gmail-body">
    <aside class="gmail-sidebar" role="navigation">
      <button type="button" class="gmail-compose">Compose</button>
      <ul class="gmail-nav-mail">
${navLis}
      </ul>
    </aside>
    <main class="gmail-main" role="main">
      <div class="gmail-toolbar" role="toolbar"></div>
      <div class="gmail-tabs" role="tablist">
        <button role="tab" aria-selected="true">Primary</button>
        <button role="tab">Promotions</button>
      </div>
      <ul class="gmail-email-list" role="list">
        <li class="gmail-email-row" role="listitem">
          <input type="checkbox" aria-label="Select" />
          <button type="button" aria-label="Star">☆</button>
          <span class="sender">Sender Name</span>
          <span class="subject">Subject line — <span class="snippet">preview text…</span></span>
          <time class="date">May 31</time>
        </li>
      </ul>
      <nav class="gmail-pagination" aria-label="Pagination">…</nav>
    </main>
    <aside class="gmail-side-panel" role="complementary" hidden></aside>
  </div>
</div>
` +
      FENCE
    );
  }

  return (
    FENCE +
    "html\n" +
    `<div class="web-app" data-url-root="/">
  <header class="app-header" role="banner"></header>
  <div class="app-body">
    <aside class="app-sidebar" role="navigation">
      <ul class="app-nav">
${navLis}
      </ul>
    </aside>
    <main class="app-main" role="main">
      <div class="app-toolbar" role="toolbar"></div>
      <div class="app-content" role="list"></div>
    </main>
  </div>
</div>
` +
    FENCE
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildRowPattern(struct: PageCaptureStruct): string {
  if (struct.listRowSamples.length === 0) {
    return "Use a horizontal **list row**: leading control(s) → primary label → secondary text → trailing meta (date/badge).";
  }
  return struct.listRowSamples
    .map(
      (s, i) =>
        `**Example row ${i + 1}** (structure only): ${s.slice(0, 120)}${s.length > 120 ? "…" : ""}`,
    )
    .join("\n\n");
}

function buildCssBlock(): string {
  return (
    FENCE +
    "css\n" +
    `/* App shell */
.gmail-app, .web-app { display: flex; flex-direction: column; min-height: 100vh; font-family: "Google Sans", Roboto, system-ui, sans-serif; }
.gmail-body, .app-body { display: flex; flex: 1; min-height: 0; }
.gmail-sidebar, .app-sidebar { width: 256px; flex-shrink: 0; overflow-y: auto; padding: 8px; }
.gmail-main, .app-main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.gmail-email-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; }
.gmail-email-row { display: grid; grid-template-columns: auto auto 180px 1fr auto; align-items: center; gap: 8px; padding: 4px 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; }
.gmail-email-row:hover { box-shadow: inset 1px 0 0 #dadce0, inset -1px 0 0 #dadce0, inset 0 1px 0 #dadce0, inset 0 -1px 0 #dadce0; }
.gmail-compose { border-radius: 16px; padding: 12px 24px; background: #c2e7ff; font-weight: 500; margin: 8px; }
` +
    FENCE
  );
}

/** Deterministic frontend replication markdown for web apps (no raw DOM dump). */
export function buildWebappReplicationSpec(
  payload: PageCapturePayload,
): string {
  const struct = payload.captureStruct;
  const product = productFromUrl(payload.url, payload.title);
  const layout =
    product === "Gmail" ? gmailLayoutAscii() : genericAppLayoutAscii();

  const navTable =
    struct.navItems.length > 0
      ? [
          "| Label | Route |",
          "|-------|-------|",
          ...struct.navItems.map(
            (n) =>
              `| ${n.text.replace(/\|/g, "/")} | ` +
              "`" +
              n.href +
              "` |",
          ),
        ].join("\n")
      : "_No nav links captured._";

  const controlsList = struct.controls
    .slice(0, 25)
    .map((c) => `- ${c.tag}${c.role ? `[${c.role}]` : ""} — ${c.label}`)
    .join("\n");

  return [
    `# Frontend replication spec — ${product}`,
    "",
    "## Source",
    "- **Type:** Web page (DOM capture)",
    `- **URL:** ${payload.url}`,
    `- **Title:** ${payload.title}`,
    "- **Page kind:** webapp",
    `- **Product:** ${product}`,
    "",
    "## Page overview",
    `${product} is a **web application** interface (not a static article). This spec describes how to **rebuild the frontend UI shell**—layout, components, navigation, and list patterns—using placeholder data only.`,
    "",
    "## Frontend layout",
    "Three-region **app shell**: fixed **header** (global search + account), left **sidebar navigation**, scrollable **main** content (toolbar + tabs + list). Optional **complementary** side panel.",
    "",
    layout,
    "",
    "## Component tree",
    buildComponentTree(product, struct),
    "",
    "## Design system notes",
    "| Token | Value (inferred for " + product + ") |",
    "|-------|----------------------------------|",
    "| Font | Roboto / system-ui sans-serif |",
    "| Primary | Google blue #1a73e8 (links, compose, active nav) |",
    "| Surface | White #fff main, light gray #f6f8fc sidebar/row hover |",
    "| Border | 1px solid #e0e0e0 dividers |",
    "| Density | Compact list rows (~40px), small 12–14px meta text |",
    "| Icons | Material-style outlined icons |",
    "| Elevation | Minimal; header shadow optional |",
    "",
    "## Navigation & routes",
    navTable,
    "",
    "## Interactive elements",
    controlsList || "_No controls captured._",
    "",
    "## List row pattern",
    buildRowPattern(struct),
    "",
    "## HTML skeleton",
    buildHtmlSkeleton(product, struct),
    "",
    "## CSS layout hints",
    buildCssBlock(),
    "",
    "## AI build prompt",
    "Use this prompt in Cursor, v0, or another coding agent:",
    "",
    "> Build a **" +
      product +
      " inbox-style web UI** (frontend only, mock data) matching the spec above.",
    "> - Stack: React + TypeScript + Tailwind (or plain HTML/CSS).",
    "> - Implement: header with search, sidebar from the navigation table, main panel with toolbar + tabs + email list rows.",
    "> - Each row: checkbox, star toggle, sender, subject + snippet, date; support hover and selected states.",
    "> - Use the HTML skeleton and CSS hints as a starting point; match Google Material density and colors.",
    "> - Do **not** connect to a real mail API; use 5–8 placeholder threads.",
    "> - Responsive: collapse sidebar below 900px width.",
    "",
    "## Constraints & unknowns",
    "- Exact CSS from Gmail is not in the DOM capture (minified classes, shadow DOM).",
    "- Pixel-perfect icons need Material Icons or SVG assets.",
    "- Live data (email bodies) is intentionally omitted—UI replication only.",
    "",
  ].join("\n");
}
