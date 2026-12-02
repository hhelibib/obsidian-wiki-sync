/** Strip YAML frontmatter from a markdown string. */
export function stripMarkdownFrontmatter(source: string): string {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

/**
 * Return the body, or the section under `heading` until the next heading of
 * the same or higher level. Returns null when the heading cannot be found.
 */
export function extractMarkdownSection(markdown: string, heading?: string): string | null {
  const body = stripMarkdownFrontmatter(markdown).replace(/^\r?\n/, "");
  if (!heading?.trim()) return body;
  const want = normalizeHeading(heading);
  const lines = body.split(/\r?\n/);
  let start = -1;
  let startLevel = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    if (normalizeHeading(match[2]) === want) {
      start = index + 1;
      startLevel = match[1].length;
      break;
    }
  }
  if (start === -1) return null;
  const output: string[] = [];
  for (let index = start; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+/);
    if (match && match[1].length <= startLevel) break;
    output.push(lines[index]);
  }
  return output.join("\n").trim();
}

function normalizeHeading(heading: string): string {
  return heading.trim().toLowerCase().replace(/\s+/g, " ");
}
