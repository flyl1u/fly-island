export type SettingsExpandText = {
  title: string;
  /** The group of auto-tuck, its delay and the tucked look. */
  tuckTitle: string;
  trigger: string;
  click: string;
  hover: string;
  /** (A) Seconds after the cursor leaves the open island before it collapses. */
  autoCollapse: string;
  autoCollapseHint: string;
  /** (B) Seconds the collapsed island idles before it tucks into a line. */
  tuckDelay: string;
  tuckDelayHint: string;
  /** How the tucked island looks: the island's rim, a short line, or nothing. */
  tuckStyle: string;
  tuckStyles: { edge: string; line: string; hidden: string };
  /** How much of the island the "edge" tuck leaves on screen. */
  tuckEdgeHeight: string;
  /** General → Tuck: the tucked look is set on the appearance page. */
  tuckLookHint: string;
  /** Unit after the number fields. */
  secondsUnit: string;
  /** Ctrl + mouse wheel over the open island switches its page. */
  ctrlWheel: string;
  ctrlWheelHint: string;
};

export const zhCN: SettingsExpandText = {
  title: "展开与收起",
  tuckTitle: "贴边隐藏",
  trigger: "展开方式",
  click: "点击",
  hover: "鼠标悬停",
  autoCollapse: "展开后自动收起",
  autoCollapseHint: "鼠标离开展开的岛屿多少秒后收回成小岛；填 0 不自动收起。",
  tuckDelay: "收起后贴边",
  tuckDelayHint: "收起的小岛闲置多少秒后贴到屏幕顶部。",
  tuckStyle: "贴边样式",
  tuckStyles: { edge: "露边", line: "细线", hidden: "隐藏" },
  tuckEdgeHeight: "露出高度",
  tuckLookHint: "贴边后的样子在「外观 → 贴边隐藏」里设置。",
  secondsUnit: "秒",
  ctrlWheel: "Ctrl + 滚轮切换页面",
  ctrlWheelHint: "展开时按住 Ctrl 滚动鼠标滚轮，按顶栏顺序切到上一页或下一页。",
};

export const en: SettingsExpandText = {
  title: "Opening & closing",
  tuckTitle: "Tuck to the edge",
  trigger: "Open the island by",
  click: "Click",
  hover: "Hover",
  autoCollapse: "Collapse the open island",
  autoCollapseHint: "Seconds after the cursor leaves the open island before it collapses; 0 keeps it open.",
  tuckDelay: "Tuck the collapsed island",
  tuckDelayHint: "Seconds the collapsed island sits idle before it slides up to the top edge.",
  tuckStyle: "Tucked look",
  tuckStyles: { edge: "Edge", line: "Line", hidden: "Hidden" },
  tuckEdgeHeight: "Visible edge",
  tuckLookHint: "How the tucked island looks is under Appearance → Tuck to the edge.",
  secondsUnit: "s",
  ctrlWheel: "Ctrl + wheel switches pages",
  ctrlWheelHint: "On the open island, hold Ctrl and turn the mouse wheel to go to the previous or next page in the header's order.",
};

export const es: SettingsExpandText = {
  title: "Abrir y cerrar",
  tuckTitle: "Esconder en el borde",
  trigger: "Abrir la isla al",
  click: "Tocar",
  hover: "Pasar el cursor",
  autoCollapse: "Contraer la isla abierta",
  autoCollapseHint: "Segundos después de que el cursor sale de la isla abierta antes de contraerse. Con 0 se queda abierta.",
  tuckDelay: "Esconder la isla contraída",
  tuckDelayHint: "Segundos que la isla contraída espera sin uso antes de subir al borde superior.",
  tuckStyle: "Aspecto escondida",
  tuckStyles: { edge: "Borde", line: "Línea", hidden: "Oculta" },
  tuckEdgeHeight: "Borde visible",
  tuckLookHint: "El aspecto de la isla escondida está en Apariencia → Esconder en el borde.",
  secondsUnit: "s",
  ctrlWheel: "Ctrl + rueda cambia de página",
  ctrlWheelHint: "Con la isla abierta, mantené Ctrl y girá la rueda del mouse para ir a la página anterior o siguiente, en el orden del encabezado.",
};
