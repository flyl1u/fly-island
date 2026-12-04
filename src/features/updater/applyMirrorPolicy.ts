import { setGithubMirrorPolicy } from "./api";
import { loadGithubMirrorPolicy } from "./storage";

/** 启动时把保存的镜像策略交给后端；不打开设置页也生效。重复调用无副作用。 */
export function applySavedGithubMirrorPolicy() {
  const policy = loadGithubMirrorPolicy();
  void setGithubMirrorPolicy(policy.enabled, policy.site).catch((error) =>
    console.error("Failed to apply the GitHub mirror policy", error));
}
