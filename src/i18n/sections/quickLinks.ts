import type { SearchEngineId } from "../../features/quick-links/types.ts";

export type QuickLinksText = {
  panelTitle: string;
  count: (count: number) => string;
  empty: string;
  open: (name: string) => string;
  openFailed: string;
  searchPlaceholder: string;
  search: string;
  searchEngine: string;
  engineNames: Record<SearchEngineId, string>;
  contextHint: string;
  /** The island's order lock: labels say what clicking the lock will do. */
  lockOrder: string;
  unlockOrder: string;
  hideNames: string;
  showNames: string;
  reorderHint: string;
  /** The island add tile label and the editor heading for a new link. */
  add: string;
  /** Tooltip when the link list has reached its cap. */
  addFull: string;
  /** Pill tabs that split the links into groups of sites. */
  tabs: {
    label: string;
    /** Label of an unnamed first tab. */
    defaultName: string;
    /** Label of an unnamed later tab; receives its 1-based position (2…5). */
    groupName: (number: number) => string;
    add: string;
    maxReached: string;
    /** Inline rename: double-click a pill, Enter or clicking away saves. */
    rename: string;
    renameHint: string;
    settingsHint: string;
    name: string;
    remove: string;
    removeHint: string;
  };
  settings: {
    title: string;
    linksHint: string;
    /** Handle label of a link row that can be dragged or moved with the arrow keys. */
    moveNamed: (name: string) => string;
    moveHint: string;
    name: string;
    url: string;
    description: string;
    noDescription: string;
    add: string;
    addHint: string;
    urlPlaceholder: string;
    invalidUrl: string;
    duplicateUrl: string;
    full: string;
    saveFailed: string;
    remove: string;
    removeNamed: (name: string) => string;
    edit: string;
    editNamed: (name: string) => string;
    close: string;
    cancel: string;
    save: string;
    preview: string;
    iconSources: Record<"letter" | "upload", string>;
    /** Tooltip of the letter option; clicking it again flips the writing mode. */
    letterIcon: string;
    /** The two ways a letter tile writes the name. */
    letterModes: Record<"initial" | "full", string>;
    /** Uploaded picture crop: scale slider, reset button and drag-to-reposition hint. */
    zoom: string;
    zoomReset: string;
    zoomHint: string;
    backgroundColor: string;
    transparentColor: string;
    customColor: string;
    colorPicker: string;
    hexColor: string;
    uploadFailed: string;
    uploadTooLarge: string;
    uploadTooLargeDimensions: string;
    searchEngine: string;
    searchEngineHint: string;
    engineNames: Record<SearchEngineId, string>;
    /** User-added search engines in settings: a name plus an http(s) URL template with %s. */
    customEngines: string;
    customEnginesHint: string;
    customEngineName: string;
    customEngineNamePlaceholder: string;
    customEngineTemplate: string;
    customEngineTemplatePlaceholder: string;
    customEngineAdd: string;
    customEngineInvalid: string;
    customEngineFull: string;
    customEngineRemove: string;
    customEngineRemoveNamed: (name: string) => string;
    empty: string;
  };
};

const ENGINE_NAMES_ZH: Record<SearchEngineId, string> = { bing: "必应", baidu: "百度", google: "谷歌" };
const ENGINE_NAMES_EN: Record<SearchEngineId, string> = { bing: "Bing", baidu: "Baidu", google: "Google" };

export const zhCN: QuickLinksText = {
  panelTitle: "快捷网址",
  count: (count) => `${count} 个网址`,
  add: "添加网址",
  addFull: "最多 30 个网址",
  empty: "还没有网址，点加号添加一个。",
  open: (name) => `打开 ${name}`,
  openFailed: "打不开这个网址，请检查链接后重试。",
  searchPlaceholder: "搜索或输入网址",
  search: "搜索",
  searchEngine: "搜索引擎",
  engineNames: ENGINE_NAMES_ZH,
  contextHint: "左键打开网址，右键可编辑或删除。",
  lockOrder: "上锁：固定图标顺序",
  unlockOrder: "开锁：按住图标拖动排序",
  hideNames: "隐藏图标名称",
  showNames: "显示图标名称",
  reorderHint: "长按图标拖动排序，拖到标签上可归入该分组；上锁后固定顺序。",
  tabs: {
    label: "标签页",
    defaultName: "常用",
    groupName: (number) => `分组 ${number}`,
    add: "新增标签页",
    maxReached: "最多 6 个标签页",
    rename: "重命名标签页",
    renameHint: "双击重命名，回车或点击空白处保存",
    settingsHint: "把不同用途的网址分到各个标签页，最多 6 个。",
    name: "当前标签页名称",
    remove: "删除当前标签页",
    removeHint: "删除后，这一页的网址会移到第一个标签页。",
  },
  settings: {
    title: "快捷网址",
    linksHint: "用标签页给网址分组；岛上图标左键打开、右键编辑，拖动手柄或按上下键调整顺序。",
    moveNamed: (name) => `调整 ${name} 的顺序`,
    moveHint: "拖动排序，或聚焦后按上下方向键",
    name: "名称",
    url: "网址",
    description: "描述",
    noDescription: "暂无描述",
    add: "新增网址",
    addHint: "可填完整网址，或直接填域名（默认使用 https）。",
    urlPlaceholder: "https://example.com",
    invalidUrl: "网址无效，只支持 http 与 https。",
    duplicateUrl: "这个网址已经存在了。",
    full: "最多只能保存 30 个网址。",
    saveFailed: "保存失败，本地存储空间可能已满。",
    remove: "删除",
    removeNamed: (name) => `删除 ${name}`,
    edit: "编辑",
    editNamed: (name) => `编辑 ${name}`,
    close: "收起",
    cancel: "取消",
    save: "保存",
    preview: "预览",
    iconSources: { letter: "文字", upload: "上传" },
    letterIcon: "文字图标：可选首字或全称",
    letterModes: { initial: "首字", full: "全称" },
    zoom: "缩放",
    zoomReset: "重置",
    zoomHint: "默认 1:1 裁剪，拖动预览可调整位置。",
    backgroundColor: "背景颜色",
    transparentColor: "透明",
    customColor: "自定义颜色",
    colorPicker: "选择颜色",
    hexColor: "颜色值",
    uploadFailed: "图片读取失败，请选择 PNG、JPEG、WebP 或 GIF 图片。",
    uploadTooLarge: "图片太大，请选择 8 MB 以内的图片。",
    uploadTooLargeDimensions: "图片尺寸过大（每边最多 8192 像素），请换一张。",
    searchEngine: "搜索引擎",
    searchEngineHint: "岛上搜索框使用的引擎，可选内置或自定义的。",
    engineNames: ENGINE_NAMES_ZH,
    customEngines: "自定义搜索引擎",
    customEnginesHint: "填写名称和搜索地址，用 %s 代表搜索词，例如 https://example.com/search?q=%s。",
    customEngineName: "引擎名称",
    customEngineNamePlaceholder: "例如：知乎",
    customEngineTemplate: "搜索地址",
    customEngineTemplatePlaceholder: "https://example.com/search?q=%s",
    customEngineAdd: "添加搜索引擎",
    customEngineInvalid: "请填写名称，并填写包含 %s 的 http(s) 搜索地址。",
    customEngineFull: "最多添加 10 个自定义搜索引擎。",
    customEngineRemove: "删除",
    customEngineRemoveNamed: (name) => `删除搜索引擎 ${name}`,
    empty: "暂无网址。",
  },
};

export const en: QuickLinksText = {
  panelTitle: "Quick links",
  count: (count) => `${count} ${count === 1 ? "link" : "links"}`,
  add: "Add link",
  addFull: "Up to 30 links",
  empty: "No links yet. Tap + to add one.",
  open: (name) => `Open ${name}`,
  openFailed: "Could not open this link. Check the URL and try again.",
  searchPlaceholder: "Search or type a URL",
  search: "Search",
  searchEngine: "Search engine",
  engineNames: ENGINE_NAMES_EN,
  contextHint: "Left-click to open a link, right-click to edit or delete it.",
  lockOrder: "Lock order: keep tiles in place",
  unlockOrder: "Unlock order: press and hold a tile to drag it",
  hideNames: "Hide icon names",
  showNames: "Show icon names",
  reorderHint: "Press and hold a tile to reorder it, or drop it on a tab to file it there. Lock to stop.",
  tabs: {
    label: "Tabs",
    defaultName: "Common",
    groupName: (number) => `Group ${number}`,
    add: "Add tab",
    maxReached: "Up to 6 tabs",
    rename: "Rename tab",
    renameHint: "Double-click to rename; press Enter or click away to save",
    settingsHint: "Group different kinds of sites on separate tabs, up to six.",
    name: "Current tab name",
    remove: "Delete tab",
    removeHint: "Its links move to the first tab.",
  },
  settings: {
    title: "Quick links",
    linksHint: "Group sites on pill tabs; left-click a tile to open it, right-click to edit it, and drag its handle or use the arrow keys to reorder.",
    moveNamed: (name) => `Reorder ${name}`,
    moveHint: "Drag to reorder, or focus and press the up or down arrow key",
    name: "Name",
    url: "URL",
    description: "Description",
    noDescription: "No description",
    add: "Add link",
    addHint: "Enter a full URL or just a domain (https is assumed).",
    urlPlaceholder: "https://example.com",
    invalidUrl: "Invalid URL. Only http and https are supported.",
    duplicateUrl: "That URL is already in your links.",
    full: "You can save up to 30 links.",
    saveFailed: "Could not save. Local storage may be full.",
    remove: "Remove",
    removeNamed: (name) => `Remove ${name}`,
    edit: "Edit",
    editNamed: (name) => `Edit ${name}`,
    close: "Close",
    cancel: "Cancel",
    save: "Save",
    preview: "Preview",
    iconSources: { letter: "Letter", upload: "Upload" },
    letterIcon: "Letter tile: choose the initial or the full name",
    letterModes: { initial: "Initial", full: "Full name" },
    zoom: "Zoom",
    zoomReset: "Reset",
    zoomHint: "1:1 crop by default; drag the preview to reposition.",
    backgroundColor: "Background colour",
    transparentColor: "Transparent",
    customColor: "Custom colour",
    colorPicker: "Pick a colour",
    hexColor: "Colour value",
    uploadFailed: "Could not read that image. Pick a PNG, JPEG, WebP or GIF file.",
    uploadTooLarge: "That image is too large (8 MB max). Pick another one.",
    uploadTooLargeDimensions: "That image's dimensions are too large (8192 px per side max). Pick another one.",
    searchEngine: "Search engine",
    searchEngineHint: "The engine used by the island's search field; pick a built-in or a custom one.",
    engineNames: ENGINE_NAMES_EN,
    customEngines: "Custom search engines",
    customEnginesHint: "Enter a name and a search URL with %s for the query, e.g. https://example.com/search?q=%s.",
    customEngineName: "Engine name",
    customEngineNamePlaceholder: "e.g. Wikipedia",
    customEngineTemplate: "Search URL",
    customEngineTemplatePlaceholder: "https://example.com/search?q=%s",
    customEngineAdd: "Add search engine",
    customEngineInvalid: "Enter a name and an http(s) search URL containing %s.",
    customEngineFull: "You can add up to 10 custom search engines.",
    customEngineRemove: "Remove",
    customEngineRemoveNamed: (name) => `Remove search engine ${name}`,
    empty: "No links yet.",
  },
};
