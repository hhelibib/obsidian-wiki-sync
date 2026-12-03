export interface PullVault {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
}

export function remoteCopyPath(localPath: string, at = new Date()): string {
  const normalized = localPath.replace(/\\/g, "/");
  const stamp = formatStamp(at);
  if (normalized.toLowerCase().endsWith(".md")) {
    return `${normalized.slice(0, -3)}.remote-${stamp}.md`;
  }
  return `${normalized}.remote-${stamp}.md`;
}

export async function uniquePath(vault: PullVault, desired: string): Promise<string> {
  if (!(await vault.exists(desired))) return desired;
  const normalized = desired.replace(/\\/g, "/");
  const md = normalized.toLowerCase().endsWith(".md");
  const base = md ? normalized.slice(0, -3) : normalized;
  for (let i = 2; i < 50; i += 1) {
    const candidate = md ? `${base}-${i}.md` : `${base}-${i}`;
    if (!(await vault.exists(candidate))) return candidate;
  }
  throw new Error(`无法为远端副本分配文件名：${desired}`);
}

export function formatStamp(at: Date): string {
  const year = at.getFullYear();
  const month = String(at.getMonth() + 1).padStart(2, "0");
  const day = String(at.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
