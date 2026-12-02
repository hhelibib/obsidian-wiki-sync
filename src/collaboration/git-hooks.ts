import { reservedGitWorkflow, type GitWorkflowHook } from "../types/collaboration";

/** Git is optional. The default reserved hook never blocks a publish. */
export function gitIsRequiredToPublish(hook?: GitWorkflowHook): boolean {
  return Boolean(hook?.enabled && hook.requireForPublish);
}

export function defaultGitWorkflowHook(): GitWorkflowHook {
  return { ...reservedGitWorkflow };
}

export async function runOptionalGitWorkflow(
  hook: GitWorkflowHook | undefined,
  input: { branch: string; title?: string; message?: string; body?: string },
): Promise<{ ran: boolean; createdBranch: boolean; openedPullRequest: boolean }> {
  if (!hook?.enabled) {
    return { ran: false, createdBranch: false, openedPullRequest: false };
  }
  let createdBranch = false;
  let openedPullRequest = false;
  if (hook.createBranch) {
    await hook.createBranch({ branch: input.branch, message: input.message });
    createdBranch = true;
  }
  if (hook.openPullRequest) {
    await hook.openPullRequest({
      branch: input.branch,
      title: input.title ?? input.branch,
      body: input.body,
    });
    openedPullRequest = true;
  }
  return { ran: true, createdBranch, openedPullRequest };
}
