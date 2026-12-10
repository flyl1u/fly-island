const en = {
  shortcut: "Pin or unpin the active window",
  setupHelp: "Choose a shortcut to start pinning windows.",
  chooseShortcut: "Set shortcut",
  clearShortcut: "Clear shortcut",
  help: "Focus a window and press the shortcut to keep it above other windows. Press it again to unpin. Closing the window also clears the pin.",
  border: "Show a border around pinned windows",
  sound: "Play a sound when pinning or unpinning",
  exclusions: "Excluded apps",
  exclusionHelp: "Enter executable names separated by commas, for example notepad.exe, calc.exe.",
  clear: "Unpin all windows",
  cleared: "All windows pinned by Fly Island were unpinned.",
  occupied: "This shortcut is already in use. Choose another shortcut or release it in the other app.",
  invalid: "Windows cannot register this combination. Try a different shortcut.",
  windowBusy: "A pinned window is unresponsive. Try again once the window responds.",
  unavailable: "Always On Top is unavailable. Try again.",
  saveFailed: "Could not save Always On Top settings.",
};

const zh: typeof en = {
  shortcut: "置顶或取消当前窗口",
  setupHelp: "设置一组快捷键后，即可用它置顶当前窗口。",
  chooseShortcut: "设置快捷键",
  clearShortcut: "清除快捷键",
  help: "先点一下目标窗口，再按快捷键置顶。再按一次取消，关闭窗口也会结束本次置顶。",
  border: "为置顶窗口显示边框",
  sound: "置顶或取消时播放提示音",
  exclusions: "排除应用",
  exclusionHelp: "填写程序文件名，用逗号分隔，例如 notepad.exe, calc.exe。",
  clear: "取消全部置顶",
  cleared: "Fly Island 置顶的窗口已全部取消置顶。",
  occupied: "快捷键已被其他应用占用。请更换快捷键，或在对方应用中释放它。",
  invalid: "Windows 无法注册此组合键，请换一个快捷键。",
  windowBusy: "有置顶窗口暂时无响应，请等它恢复后重试。",
  unavailable: "窗口置顶暂不可用，请重试。",
  saveFailed: "无法保存窗口置顶设置。",
};

export const windowTopmostText = (locale: string) => locale.toLowerCase().startsWith("zh") ? zh : en;
