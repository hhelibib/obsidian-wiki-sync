import { TaskController, type TaskProgress } from "../api/task-control";

export type PullProgressHandler = (progress: TaskProgress) => void;

const running = new Set<string>();

export function pullRangeKey(siteId: string, remoteRoot: string, locales: string[]): string {
  return `${siteId}::${remoteRoot}::${[...locales].sort().join(",")}`;
}

export function beginPullRange(key: string): () => void {
  if (running.has(key)) {
    throw new Error("同一站点与目标范围已有拉取任务在运行，请等待结束后再试");
  }
  running.add(key);
  return () => {
    running.delete(key);
  };
}

export function isPullRangeRunning(key: string): boolean {
  return running.has(key);
}

export { TaskController };
