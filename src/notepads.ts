import * as fs from "node:fs";
import * as path from "node:path";
import type { NotepadCategory } from "./omp-types.ts";

export const NOTEPAD_CATEGORIES: readonly NotepadCategory[] = [
  "learnings",
  "decisions",
  "issues",
  "problems",
];

const CATEGORY_TITLES: Record<NotepadCategory, string> = {
  learnings: "Learnings & Verification Evidence",
  decisions: "Architectural & Design Decisions",
  issues: "Known Issues & Caveats",
  problems: "Blockers & Root-Cause Notes",
};

export function normalizeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "active-plan";
}

export function getNotepadsDir(cwd: string, slug: string): string {
  return path.join(cwd, ".sisyphus", "notepads", normalizeSlug(slug));
}

export function getNotepadFilePath(cwd: string, slug: string, category: NotepadCategory): string {
  return path.join(getNotepadsDir(cwd, slug), `${category}.md`);
}

export function appendNotepad(
  cwd: string,
  slug: string,
  category: NotepadCategory,
  entry: string,
  authorRole: string,
): string {
  const dir = getNotepadsDir(cwd, slug);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const filePath = getNotepadFilePath(cwd, slug, category);
  const trimmed = entry.trim();
  if (!trimmed) {
    throw new Error("Notepad entry cannot be empty.");
  }

  let prefix = "";
  if (!fs.existsSync(filePath)) {
    prefix = `# ${CATEGORY_TITLES[category]} (${normalizeSlug(slug)})\n\n`;
  } else {
    const current = fs.readFileSync(filePath, "utf8");
    if (current.length > 0 && !current.endsWith("\n")) {
      prefix = "\n";
    }
  }

  const stamp = new Date().toISOString();
  const block = `${prefix}### [${stamp}] (${authorRole})\n${trimmed}\n\n`;
  fs.appendFileSync(filePath, block, "utf8");
  return filePath;
}

export function readNotepadCategory(
  cwd: string,
  slug: string,
  category: NotepadCategory,
): string {
  const filePath = getNotepadFilePath(cwd, slug, category);
  if (!fs.existsSync(filePath)) return "";
  return fs.readFileSync(filePath, "utf8");
}

export function readNotepadsSummary(
  cwd: string,
  slug: string,
  maxChars = 3200,
): string {
  const sections: string[] = [];
  for (const category of NOTEPAD_CATEGORIES) {
    const content = readNotepadCategory(cwd, slug, category).trim();
    if (!content) continue;
    // Strip the top H1 header to save tokens
    const body = content.replace(/^# [^\r\n]+\r?\n+/, "").trim();
    if (!body) continue;
    const perCategoryBudget = Math.floor(maxChars / 4);
    const clipped =
      body.length > perCategoryBudget
        ? `...(earlier entries omitted)...\n${body.slice(-perCategoryBudget)}`
        : body;
    sections.push(`#### ${category}.md\n${clipped}`);
  }

  if (sections.length === 0) return "";
  const joined = sections.join("\n\n");
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, maxChars)}\n...(truncated)...`;
}
