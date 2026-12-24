export type SettingsClipboardText = {
  title: string;
  displayTitle: string;
  captureImages: string;
  maxItems: string;
  visibleRows: string;
  hoverPreview: string;
  detached: string;
  /** Unpinned clipboard window closes when another window is clicked. */
  closeOnBlur: string;
  closeOnBlurHint: string;
  /** Where the history and its images are stored. */
  storageTitle: string;
  storageFolder: string;
  storageHint: string;
  storageHistoryExists: string;
  storageImagesUnavailable: string;
  storageInvalidPath: string;
  storagePermission: string;
  storageInUse: string;
  storageFull: string;
  storageUnsafeFile: string;
  storageMove: string;
  storageMoving: string;
  storageMoved: string;
  storageReset: string;
  storageChoose: string;
  shortcut: string;
  shortcutEnabled: string;
  pressKeys: string;
};

export const zhCN: SettingsClipboardText = {
  title: "记录内容",
  displayTitle: "显示与窗口",
  captureImages: "记录图片",
  maxItems: "最多保存几条",
  visibleRows: "一次显示几条",
  hoverPreview: "悬停时预览完整内容",
  detached: "在单独窗口中打开剪贴板",
  closeOnBlur: "点击窗口外时关闭",
  closeOnBlurHint: "仅在窗口未钉选时生效",
  storageTitle: "存储位置",
  storageFolder: "剪贴板数据文件夹",
  storageHint: "更换文件夹时会把已有记录和图片一起移过去，全部复制成功后才删除旧文件",
  storageMove: "移动到此处",
  storageHistoryExists: "目标文件夹已有 clipboard-history.json。请选择空文件夹，或先备份并移走原有的历史文件和图片文件夹。",
  storageImagesUnavailable: "目标中有同名但内容不同的图片。请选择空文件夹，或备份并移走冲突的图片。",
  storageInvalidPath: "无法使用此路径。请检查磁盘是否可用，并填写不含“..”的完整文件夹路径。",
  storagePermission: "没有足够的权限。请检查原文件夹和目标文件夹的读写权限。",
  storageInUse: "文件正被占用。请关闭使用剪贴板历史或图片的程序，然后重试。",
  storageFull: "磁盘空间不足。请释放空间或选择另一个磁盘上的文件夹。",
  storageUnsafeFile: "检测到链接或异常文件。请先备份剪贴板数据，检查历史、图片和位置文件，再重试。",
  storageMoving: "正在移动…",
  storageMoved: "已移动",
  storageReset: "恢复默认位置",
  storageChoose: "选择剪贴板数据文件夹",
  shortcut: "剪贴板快捷键",
  shortcutEnabled: "启用剪贴板快捷键",
  pressKeys: "按下组合键",
};

export const en: SettingsClipboardText = {
  title: "What's saved",
  displayTitle: "Display & window",
  captureImages: "Record images",
  maxItems: "Max entries",
  visibleRows: "Visible rows",
  hoverPreview: "Preview full content on hover",
  detached: "Open in a separate window",
  closeOnBlur: "Close when clicking elsewhere",
  closeOnBlurHint: "Only while the window is not pinned",
  storageTitle: "Storage",
  storageFolder: "Clipboard data folder",
  storageHint: "Changing the folder moves the existing history and images with it; old files are removed only after everything has been copied",
  storageMove: "Move here",
  storageHistoryExists: "This folder already contains clipboard-history.json. Choose an empty folder or back up and move the existing history file and image folder first.",
  storageImagesUnavailable: "An image in the destination has the same name but different contents. Choose an empty folder or back up and move the conflicting image.",
  storageInvalidPath: "This path is unavailable. Check the drive and enter an absolute folder path without “..”.",
  storagePermission: "Access denied. Check read and write permissions for both the source and destination folders.",
  storageInUse: "A file is in use. Close any apps using the clipboard history or images and try again.",
  storageFull: "The disk is full. Free up space or choose a folder on another drive.",
  storageUnsafeFile: "A link or unexpected file was found. Back up your clipboard data and check the history, images and location file before retrying.",
  storageMoving: "Moving…",
  storageMoved: "Moved",
  storageReset: "Use default folder",
  storageChoose: "Choose the clipboard data folder",
  shortcut: "Clipboard shortcut",
  shortcutEnabled: "Enable clipboard shortcut",
  pressKeys: "Press keys",
};
