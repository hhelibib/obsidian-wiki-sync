/**
 * Lightweight cancellation and progress for long-running sync or pull tasks.
 */
export class TaskController {
  private readonly controller = new AbortController();
  private reasonText = "";

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get aborted(): boolean {
    return this.controller.signal.aborted;
  }

  get reason(): string {
    return this.reasonText;
  }

  cancel(reason = "已取消任务"): void {
    if (this.controller.signal.aborted) return;
    this.reasonText = reason;
    this.controller.abort(reason);
  }
}

export interface TaskProgress {
  phase: "scan" | "read" | "write" | "done" | "cancelled" | "error";
  total?: number;
  completed?: number;
  message?: string;
}
