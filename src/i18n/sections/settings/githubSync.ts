export type SettingsGithubSyncText = {
  title: string;
  hint: string;
  statusTitle: string;
  neverSynced: string;
  syncedAt: (time: string) => string;
  remoteAvailable: string;
  lastError: (error: string) => string;
  repositoryGroup: string;
  contentGroup: string;
  repo: string;
  repoHint: string;
  branch: string;
  branchHint: string;
  folder: string;
  folderHint: string;
  token: string;
  tokenHint: string;
  tokenPermissions: string;
  tokenSaved: string;
  tokenPlaceholder: string;
  passphrase: string;
  passphraseHint: string;
  passphraseSaved: string;
  passphrasePlaceholder: string;
  auto: string;
  autoHint: string;
  interval: string;
  intervalHint: string;
  intervalUnit: string;
  clipboard: string;
  clipboardHint: string;
  device: string;
  deviceHint: string;
  save: string;
  saveHint: string;
  saved: string;
  syncNow: string;
  syncing: string;
  restore: string;
  restoreHint: string;
  confirmRestore: string;
  confirmRestoreAction: string;
  cancel: string;
  upToDate: string;
  uploaded: string;
  uploadedWithConflict: (path: string) => string;
  remoteAvailableAction: string;
  noRemote: string;
  forceUpload: string;
  forceUploadHint: string;
  secretsHint: string;
  privateOnly: string;
  needConfig: string;
  repoRequired: string;
  tokenRequired: string;
  tokenMissing: string;
  publicRepo: string;
  noWrite: string;
  badInput: string;
  sameSecret: string;
  keyring: string;
  passphraseMissing: string;
  passphraseWrong: string;
  remoteCorrupt: string;
  localChanges: string;
  http401: string;
  http403: string;
  http404: string;
  rateLimited: string;
  tooLarge: string;
  conflict: string;
  network: string;
  failed: (message: string) => string;
};

export const zhCN: SettingsGithubSyncText = {
  title: "GitHub 同步",
  hint: "把设置、插件和代理偏好加密后备份到私有 GitHub 仓库，并在另一台电脑恢复。",
  statusTitle: "同步状态",
  neverSynced: "尚未同步",
  syncedAt: (time) => `上次同步：${time}`,
  remoteAvailable: "云端有更新的备份",
  lastError: (error) => `上次同步失败：${error}`,
  repositoryGroup: "GitHub 仓库",
  contentGroup: "同步内容",
  repo: "仓库",
  repoHint: "已存在的私有仓库，格式 owner/repo。",
  branch: "分支",
  branchHint: "留空使用默认分支；空仓库首次同步会初始化默认分支。",
  folder: "文件夹",
  folderHint: "备份保存在 <folder>/fly-island/fly-island.backup.json，可留空。",
  token: "GitHub 令牌",
  tokenHint: "细粒度 Token，授予该仓库 Contents 读写权限；只保存在本机。",
  tokenPermissions: "所需权限：Repository permissions → Contents 选 Read and write；Metadata 保持默认 Read-only。Account permissions 不用勾选，Actions / Administration / Secrets 等都不需要。",
  tokenSaved: "已保存，输入新的即可替换",
  tokenPlaceholder: "github_pat_…",
  passphrase: "口令",
  passphraseHint: "用于加密备份。留空则明文上传；请务必使用私有仓库。",
  passphraseSaved: "已保存，输入新的即可替换",
  passphrasePlaceholder: "设置一个口令",
  auto: "自动同步",
  autoHint: "设置变化后按间隔自动上传；不会自动覆盖本机配置。",
  interval: "同步间隔",
  intervalHint: "自动同步检查本地变化的间隔。",
  intervalUnit: "分钟",
  clipboard: "包含剪贴板历史",
  clipboardHint: "剪贴板历史可能含私人信息，默认不包含。",
  device: "设备名",
  deviceHint: "用于冲突备份的文件名，默认取电脑名。",
  save: "保存设置",
  saveHint: "保存后立即生效。",
  saved: "设置已保存。",
  syncNow: "立即同步",
  syncing: "正在同步…",
  restore: "从云端恢复",
  restoreHint: "将覆盖本机设置并重启 Fly Island。",
  confirmRestore: "确认恢复？本机设置会被云端备份替换，应用将重启。",
  confirmRestoreAction: "确认覆盖并重启",
  cancel: "取消",
  upToDate: "已是最新，无需上传。",
  uploaded: "备份已上传到 GitHub。",
  uploadedWithConflict: (path) => `已上传；云端旧备份已保留在 ${path}。`,
  remoteAvailableAction: "云端有更新的备份，点击「从云端恢复」。",
  noRemote: "云端还没有备份。",
  forceUpload: "上传本机并覆盖云端",
  forceUploadHint: "云端备份会先保存为冲突副本，不会直接丢失。",
  secretsHint: "令牌和口令只保存在 Windows 凭据管理器，不会写进备份。",
  privateOnly: "只支持私有仓库；公开仓库会暴露备份历史。",
  needConfig: "先填写仓库和令牌。",
  repoRequired: "请填写仓库，格式为 owner/repo。",
  tokenRequired: "请填写 GitHub 令牌。",
  tokenMissing: "尚未保存 GitHub 令牌。",
  publicRepo: "该仓库不是私有仓库，已拒绝同步。",
  noWrite: "令牌没有该仓库的 Contents 写入权限。",
  badInput: "仓库、分支、文件夹或密钥格式不正确。",
  sameSecret: "令牌和口令不能相同。",
  keyring: "无法访问 Windows 凭据管理器。",
  passphraseMissing: "云端备份已加密，请填写口令。",
  passphraseWrong: "口令不正确，无法解密云端备份。",
  remoteCorrupt: "云端文件不是有效的 Fly Island 备份。",
  localChanges: "本机配置在上次同步后有改动，确认后才会覆盖。",
  http401: "GitHub 拒绝了令牌，请检查是否过期或被撤销。",
  http403: "GitHub 拒绝访问，请检查令牌权限和仓库规则。",
  http404: "找不到仓库或分支，请检查名称和令牌的仓库访问权限。",
  rateLimited: "GitHub 请求过于频繁，请稍后再试。",
  tooLarge: "备份超过 64 MB，请不包含剪贴板历史后重试。",
  conflict: "云端文件在同步过程中被修改，请重试。",
  network: "无法连接 GitHub，请检查网络或代理。",
  failed: (message) => `同步失败：${message}`,
};

export const en: SettingsGithubSyncText = {
  title: "GitHub sync",
  hint: "Back up settings, plugins and agent preferences to a private GitHub repository, encrypted, and restore them on another computer.",
  statusTitle: "Sync status",
  neverSynced: "Not synced yet",
  syncedAt: (time) => `Last sync: ${time}`,
  remoteAvailable: "A newer backup is on GitHub",
  lastError: (error) => `Last sync failed: ${error}`,
  repositoryGroup: "GitHub repository",
  contentGroup: "Sync contents",
  repo: "Repository",
  repoHint: "An existing private repository, in owner/repo form.",
  branch: "Branch",
  branchHint: "Leave empty for the default branch. An empty repository is initialized on the first sync.",
  folder: "Folder",
  folderHint: "The backup lives at <folder>/fly-island/fly-island.backup.json; may be empty.",
  token: "GitHub token",
  tokenHint: "A fine-grained token with Contents read and write for this repository. Kept on this computer only.",
  tokenPermissions: "Required permissions: Repository permissions → Contents: Read and write; leave Metadata at its default Read-only. No Account permissions; do not enable Actions, Administration, Secrets or anything else.",
  tokenSaved: "Saved; type a new one to replace it",
  tokenPlaceholder: "github_pat_…",
  passphrase: "Passphrase",
  passphraseHint: "Encrypts the backup. Empty uploads plain JSON; always use a private repository.",
  passphraseSaved: "Saved; type a new one to replace it",
  passphrasePlaceholder: "Choose a passphrase",
  auto: "Automatic sync",
  autoHint: "Uploads changed settings at the interval below. It never overwrites this computer on its own.",
  interval: "Sync interval",
  intervalHint: "How often automatic sync looks for local changes.",
  intervalUnit: "minutes",
  clipboard: "Include clipboard history",
  clipboardHint: "Clipboard history may contain private information; it is excluded by default.",
  device: "Device name",
  deviceHint: "Names conflict copies; defaults to the computer name.",
  save: "Save settings",
  saveHint: "Takes effect as soon as it is saved.",
  saved: "Settings saved.",
  syncNow: "Sync now",
  syncing: "Syncing…",
  restore: "Restore from GitHub",
  restoreHint: "Replaces this computer's settings and restarts Fly Island.",
  confirmRestore: "Restore now? This computer's settings will be replaced by the GitHub backup, and Fly Island will restart.",
  confirmRestoreAction: "Replace and restart",
  cancel: "Cancel",
  upToDate: "Already up to date.",
  uploaded: "Backup uploaded to GitHub.",
  uploadedWithConflict: (path) => `Uploaded; the previous GitHub backup was kept at ${path}.`,
  remoteAvailableAction: "A newer backup is on GitHub. Use Restore from GitHub.",
  noRemote: "There is no backup on GitHub yet.",
  forceUpload: "Upload this computer over GitHub",
  forceUploadHint: "The GitHub backup is kept as a conflict copy first.",
  secretsHint: "The token and passphrase are kept in Windows Credential Manager, never in the backup.",
  privateOnly: "Only private repositories are supported; a public one would expose every backup.",
  needConfig: "Enter a repository and token first.",
  repoRequired: "Enter the repository in owner/repo form.",
  tokenRequired: "Enter the GitHub token.",
  tokenMissing: "No GitHub token is saved.",
  publicRepo: "That repository is not private, so sync was refused.",
  noWrite: "The token cannot write Contents in that repository.",
  badInput: "The repository, branch, folder or secret has an invalid format.",
  sameSecret: "The token and passphrase must differ.",
  keyring: "Windows Credential Manager could not be reached.",
  passphraseMissing: "The backup is encrypted; enter its passphrase.",
  passphraseWrong: "The passphrase cannot decrypt the backup.",
  remoteCorrupt: "The GitHub file is not a valid Fly Island backup.",
  localChanges: "This computer changed since the last sync; confirm before replacing it.",
  http401: "GitHub refused the token. Check that it has not expired or been revoked.",
  http403: "GitHub refused access. Check the token permissions and repository rules.",
  http404: "Repository or branch not found. Check the name and the token's repository access.",
  rateLimited: "GitHub is rate limiting requests; try again later.",
  tooLarge: "The backup exceeds 64 MB. Exclude clipboard history and try again.",
  conflict: "The GitHub file changed during the sync. Try again.",
  network: "Could not reach GitHub. Check the network or proxy.",
  failed: (message) => `Sync failed: ${message}`,
};
