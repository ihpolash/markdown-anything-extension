import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

export const ACCEPTED_EXTENSIONS = ["pdf", "docx", "txt", "md", "markdown", "csv"];
export const ACCEPT_ATTR = ".pdf,.docx,.txt,.md,.markdown,.csv";

export async function convertFileToMarkdown(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Limit is 50 MB.`);
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";

  if (ext === "pdf") return convertPdf(file);
  if (ext === "docx") return convertDocx(file);
  if (["txt", "md", "markdown", "csv"].includes(ext)) return file.text();

  throw new Error(
    `Unsupported file type ".${ext}". Supported: ${ACCEPTED_EXTENSIONS.join(", ")}.`,
  );
}

async function convertPdf(file: File): Promise<string> {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await getDocument({ data: arrayBuffer }).promise;
  const parts: string[] = [`# ${file.name}\n`];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/[ \t]+/g, " ")
      .trim();
    if (text) {
      parts.push(pdf.numPages > 1 ? `## Page ${i}\n\n${text}` : text);
    }
  }

  return parts.join("\n\n");
}

async function convertDocx(file: File): Promise<string> {
  const mammoth = await import("mammoth");
  const TurndownService = (await import("turndown")).default;
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const td = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
  return `# ${file.name}\n\n${td.turndown(result.value)}`;
}
