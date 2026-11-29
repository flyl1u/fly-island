export type SettingsSearchText = {
  placeholder: string;
  label: string;
  clear: string;
  title: string;
  resultCount: (count: number) => string;
  noResults: string;
  loading: string;
  page: string;
};

export const zhCN: SettingsSearchText = {
  placeholder: "搜索设置",
  label: "搜索设置",
  clear: "清除搜索",
  title: "搜索结果",
  resultCount: (count) => `找到 ${count} 项`,
  noResults: "没有找到相关设置",
  loading: "正在整理设置项…",
  page: "页面",
};

export const en: SettingsSearchText = {
  placeholder: "Search settings",
  label: "Search settings",
  clear: "Clear search",
  title: "Search results",
  resultCount: (count) => `${count} ${count === 1 ? "result" : "results"}`,
  noResults: "No matching settings",
  loading: "Preparing settings…",
  page: "Page",
};
