import type { DocumentVault } from "../../src/documents/vault";

export class MemoryVault implements DocumentVault {
  readonly files = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [path, content] of Object.entries(initial)) {
      this.files.set(normalize(path), content);
    }
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(normalize(path));
  }

  async read(path: string): Promise<string> {
    const content = this.files.get(normalize(path));
    if (content == null) throw new Error(`missing file: ${path}`);
    return content;
  }

  async write(path: string, data: string): Promise<void> {
    this.files.set(normalize(path), data);
  }

  async mkdir(): Promise<void> {
    return;
  }

  async list(path: string): Promise<{ files: string[]; folders: string[] }> {
    const prefix = normalize(path).replace(/\/+$/, "");
    const files: string[] = [];
    const folders = new Set<string>();
    for (const file of this.files.keys()) {
      if (prefix && file !== prefix && !file.startsWith(`${prefix}/`)) continue;
      const rest = prefix ? file.slice(prefix.length).replace(/^\/+/, "") : file;
      if (!rest) continue;
      const slash = rest.indexOf("/");
      if (slash === -1) files.push(file);
      else folders.add(`${prefix}/${rest.slice(0, slash)}`);
    }
    return { files, folders: [...folders] };
  }

  async listFiles(): Promise<string[]> {
    return [...this.files.keys()];
  }
}

function normalize(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}
