/** World clock panel, collapsed secondary clock, and settings copy in all five host locales. */
export type WorldClockText = {
  title: string;
  local: string;
  manage: string;
  today: string;
  yesterday: string;
  tomorrow: string;
  sameAsLocal: string;
  daytime: string;
  nighttime: string;
  pinnedBadge: string;
  pinHint: string;
  pinnedFeedback: (label: string) => string;
  pinAction: (label: string) => string;
  emptyHint: string;
  addAction: string;
  collapsedLabel: (localTime: string, secondaryLabel: string, secondaryTime: string) => string;
  openWorldClock: (localTime: string) => string;
  settingsTitle: string;
  settingsFooter: string;
  showSecondary: string;
  showSecondaryHintEmpty: string;
  showSecondaryHintPinned: (label: string) => string;
  secondaryTooNarrow: string;
  widenIslandClock: string;
  secondaryNeedsClock: string;
  enableIslandClock: string;
  showInBar: string;
  barRequired: string;
  addRowTitle: string;
  addRowCount: (count: number, max: number) => string;
  searchPlaceholder: string;
  searchAriaLabel: string;
  noMatches: string;
  limitReached: (max: number) => string;
  alreadyAdded: string;
  pinnedTag: string;
  labelAria: (timeZone: string) => string;
  pinToCollapsed: (label: string) => string;
  moveUp: (label: string) => string;
  moveDown: (label: string) => string;
  remove: (label: string) => string;
};

export const zhCN: WorldClockText = {
  title: "世界时钟",
  local: "本地",
  manage: "管理",
  today: "今天",
  yesterday: "昨天",
  tomorrow: "明天",
  sameAsLocal: "同本地",
  daytime: "白天",
  nighttime: "夜间",
  pinnedBadge: "收起显示",
  pinHint: "置顶",
  pinnedFeedback: (label) => `已将「${label}」置顶到收起态显示`,
  pinAction: (label) => `将 ${label} 置顶为收起态第二时区`,
  emptyHint: "添加常用城市时区，收起态双地显示，展开一眼对比。",
  addAction: "去设置添加时区",
  collapsedLabel: (localTime, secondaryLabel, secondaryTime) => `当前时间 ${localTime}，${secondaryLabel} ${secondaryTime}，点击打开世界时钟`,
  openWorldClock: (localTime) => `当前时间 ${localTime}，点击打开世界时钟`,
  settingsTitle: "世界时钟",
  settingsFooter: "全部时区与夏令时由系统本地计算，无需联网。排第一的时区会显示在收起态时间旁。",
  showSecondary: "收起态显示第二时区",
  showSecondaryHintEmpty: "添加时区后，排第一的时区会显示在收起态时间旁",
  showSecondaryHintPinned: (label) => `当前收起态显示：${label}`,
  secondaryTooNarrow: "当前宽度不足，收起态已隐藏第二时区。",
  widenIslandClock: "调宽以显示",
  secondaryNeedsClock: "开启岛上时间后，收起态才能显示第二时区。",
  enableIslandClock: "开启岛上时间",
  showInBar: "在图标栏显示世界时钟入口",
  barRequired: "收起的小岛没有显示时间，世界时钟入口会保留在图标栏",
  addRowTitle: "添加时区",
  addRowCount: (count, max) => `已添加 ${count} / ${max}`,
  searchPlaceholder: "城市、拼音、缩写或时区",
  searchAriaLabel: "搜索城市或时区",
  noMatches: "未找到匹配的时区，试试英文名、缩写或 IANA 名称。",
  limitReached: (max) => `最多添加 ${max} 个时区，删除一项后再添加。`,
  alreadyAdded: "已添加",
  pinnedTag: "收起态显示",
  labelAria: (timeZone) => `${timeZone} 的显示标签`,
  pinToCollapsed: (label) => `将 ${label} 设为收起态显示`,
  moveUp: (label) => `上移 ${label}`,
  moveDown: (label) => `下移 ${label}`,
  remove: (label) => `删除 ${label}`,
};

export const en: WorldClockText = {
  title: "World clock",
  local: "Local",
  manage: "Manage",
  today: "Today",
  yesterday: "Yesterday",
  tomorrow: "Tomorrow",
  sameAsLocal: "Same time",
  daytime: "Daytime",
  nighttime: "Nighttime",
  pinnedBadge: "On bar",
  pinHint: "Pin",
  pinnedFeedback: (label) => `Pinned "${label}" to the collapsed bar`,
  pinAction: (label) => `Pin ${label} as the collapsed secondary clock`,
  emptyHint: "Add cities to show a second time zone on the bar and compare them here.",
  addAction: "Add time zones in Settings",
  collapsedLabel: (localTime, secondaryLabel, secondaryTime) => `Current time ${localTime}, ${secondaryLabel} ${secondaryTime}. Open world clock`,
  openWorldClock: (localTime) => `Current time ${localTime}. Open world clock`,
  settingsTitle: "World clock",
  settingsFooter: "All time zones and DST are calculated locally offline. The first zone appears beside the collapsed clock.",
  showSecondary: "Show second time zone when collapsed",
  showSecondaryHintEmpty: "Once added, the first time zone appears beside the collapsed clock",
  showSecondaryHintPinned: (label) => `Shown when collapsed: ${label}`,
  secondaryTooNarrow: "The collapsed island is too narrow for the second time zone.",
  widenIslandClock: "Widen to show it",
  secondaryNeedsClock: "Turn on the island clock to show the second time zone when collapsed.",
  enableIslandClock: "Turn on the island clock",
  showInBar: "Show world clock in the icon bar",
  barRequired: "Time is not shown on the collapsed island. World clock stays in the icon bar.",
  addRowTitle: "Add time zone",
  addRowCount: (count, max) => `${count} / ${max} added`,
  searchPlaceholder: "City, code, or time zone",
  searchAriaLabel: "Search cities or time zones",
  noMatches: "No matching time zones. Try a city name, code, or IANA zone.",
  limitReached: (max) => `Up to ${max} time zones reached. Remove one to add another.`,
  alreadyAdded: "Added",
  pinnedTag: "Shown collapsed",
  labelAria: (timeZone) => `Short label for ${timeZone}`,
  pinToCollapsed: (label) => `Pin ${label} to collapsed bar`,
  moveUp: (label) => `Move ${label} up`,
  moveDown: (label) => `Move ${label} down`,
  remove: (label) => `Remove ${label}`,
};

export const es: WorldClockText = {
  title: "Reloj mundial",
  local: "Local",
  manage: "Gestionar",
  today: "Hoy",
  yesterday: "Ayer",
  tomorrow: "Mañana",
  sameAsLocal: "Misma hora",
  daytime: "Día",
  nighttime: "Noche",
  pinnedBadge: "En barra",
  pinHint: "Fijar",
  pinnedFeedback: (label) => `«${label}» fijado en la barra contraída`,
  pinAction: (label) => `Fijar ${label} como segundo reloj contraído`,
  emptyHint: "Añade ciudades para ver una segunda zona horaria en la barra y compararlas aquí.",
  addAction: "Añadir zonas en Ajustes",
  collapsedLabel: (localTime, secondaryLabel, secondaryTime) => `Hora actual ${localTime}, ${secondaryLabel} ${secondaryTime}. Abrir reloj mundial`,
  openWorldClock: (localTime) => `Hora actual ${localTime}. Abrir reloj mundial`,
  settingsTitle: "Reloj mundial",
  settingsFooter: "Las zonas horarias y el horario de verano se calculan sin conexión. La primera aparece en la barra contraída.",
  showSecondary: "Mostrar segunda zona al contraer",
  showSecondaryHintEmpty: "Al añadir una zona, la primera aparecerá junto a la hora contraída",
  showSecondaryHintPinned: (label) => `Visible al contraer: ${label}`,
  secondaryTooNarrow: "La isla contraída es demasiado estrecha para la segunda zona horaria.",
  widenIslandClock: "Ampliar para mostrarla",
  secondaryNeedsClock: "Activa el reloj de la isla para ver la segunda zona al contraerla.",
  enableIslandClock: "Activar el reloj de la isla",
  showInBar: "Mostrar reloj mundial en la barra de iconos",
  barRequired: "La hora no aparece en la isla contraída. El reloj mundial permanece en la barra.",
  addRowTitle: "Añadir zona horaria",
  addRowCount: (count, max) => `${count} / ${max} añadidas`,
  searchPlaceholder: "Ciudad, código o zona horaria",
  searchAriaLabel: "Buscar ciudades o zonas horarias",
  noMatches: "No hay zonas horarias coincidentes. Prueba con otra ciudad o zona IANA.",
  limitReached: (max) => `Límite de ${max} zonas alcanzado. Elimina una para añadir otra.`,
  alreadyAdded: "Añadida",
  pinnedTag: "En barra contraída",
  labelAria: (timeZone) => `Etiqueta corta para ${timeZone}`,
  pinToCollapsed: (label) => `Fijar ${label} en la barra contraída`,
  moveUp: (label) => `Subir ${label}`,
  moveDown: (label) => `Bajar ${label}`,
  remove: (label) => `Eliminar ${label}`,
};

export const ja: WorldClockText = {
  title: "世界時計",
  local: "現地",
  manage: "管理",
  today: "今日",
  yesterday: "昨日",
  tomorrow: "明日",
  sameAsLocal: "現地と同じ",
  daytime: "昼",
  nighttime: "夜",
  pinnedBadge: "バーに表示",
  pinHint: "固定",
  pinnedFeedback: (label) => `「${label}」を折りたたみ表示に固定しました`,
  pinAction: (label) => `${label} を折りたたみ時の第2タイムゾーンに固定`,
  emptyHint: "都市を追加すると、折りたたみ時の2都市表示やここでの比較ができます。",
  addAction: "設定でタイムゾーンを追加",
  collapsedLabel: (localTime, secondaryLabel, secondaryTime) => `現在時刻 ${localTime}、${secondaryLabel} ${secondaryTime}。世界時計を開く`,
  openWorldClock: (localTime) => `現在時刻 ${localTime}。世界時計を開く`,
  settingsTitle: "世界時計",
  settingsFooter: "タイムゾーンと夏時間はすべてローカルでオフライン計算されます。先頭の都市が折りたたみ時に表示されます。",
  showSecondary: "折りたたみ時に第2タイムゾーンを表示",
  showSecondaryHintEmpty: "タイムゾーンを追加すると、先頭の都市が折りたたみ時計の横に表示されます",
  showSecondaryHintPinned: (label) => `折りたたみ表示中：${label}`,
  secondaryTooNarrow: "折りたたんだアイランドの幅が足りず、第2タイムゾーンが非表示になっています。",
  widenIslandClock: "幅を広げて表示",
  secondaryNeedsClock: "折りたたみ時に第2タイムゾーンを表示するには、アイランドの時計をオンにしてください。",
  enableIslandClock: "アイランドの時計をオンにする",
  showInBar: "アイコンバーに世界時計を表示",
  barRequired: "折りたたみ時に時計が表示されていないため、世界時計をアイコンバーに残します",
  addRowTitle: "タイムゾーンを追加",
  addRowCount: (count, max) => `${count} / ${max} 追加済み`,
  searchPlaceholder: "都市名・略称・タイムゾーン",
  searchAriaLabel: "都市またはタイムゾーンを検索",
  noMatches: "一致するタイムゾーンが見つかりません。都市名や IANA 名をお試しください。",
  limitReached: (max) => `上限の ${max} 件に達しました。削除してから追加してください。`,
  alreadyAdded: "追加済み",
  pinnedTag: "折りたたみ表示",
  labelAria: (timeZone) => `${timeZone} の短縮ラベル`,
  pinToCollapsed: (label) => `${label} を折りたたみ表示に固定`,
  moveUp: (label) => `${label} を上へ移動`,
  moveDown: (label) => `${label} を下へ移動`,
  remove: (label) => `${label} を削除`,
};

export const ko: WorldClockText = {
  title: "세계 시계",
  local: "현지",
  manage: "관리",
  today: "오늘",
  yesterday: "어제",
  tomorrow: "내일",
  sameAsLocal: "현지 동일",
  daytime: "낮",
  nighttime: "밤",
  pinnedBadge: "접힘 표시",
  pinHint: "고정",
  pinnedFeedback: (label) => `"${label}"을(를) 접힌 상태 표시에 고정했습니다`,
  pinAction: (label) => `${label}을(를) 접힌 상태 보조 시간대로 고정`,
  emptyHint: "도시를 추가하면 접힌 상태의 듀얼 시계와 한눈에 비교하는 세계 시계를 쓸 수 있습니다.",
  addAction: "설정에서 시간대 추가",
  collapsedLabel: (localTime, secondaryLabel, secondaryTime) => `현재 시각 ${localTime}, ${secondaryLabel} ${secondaryTime}. 세계 시계 열기`,
  openWorldClock: (localTime) => `현재 시각 ${localTime}. 세계 시계 열기`,
  settingsTitle: "세계 시계",
  settingsFooter: "모든 시간대와 서머타임은 오프라인에서 로컬로 계산됩니다. 첫 번째 시간대가 접힌 시계 옆에 표시됩니다.",
  showSecondary: "접힌 상태에서 보조 시간대 표시",
  showSecondaryHintEmpty: "시간대를 추가하면 첫 번째 항목이 접힌 시계 옆에 표시됩니다",
  showSecondaryHintPinned: (label) => `현재 접힘 표시: ${label}`,
  secondaryTooNarrow: "접힌 아일랜드의 폭이 좁아 보조 시간대가 숨겨졌습니다.",
  widenIslandClock: "폭을 넓혀 표시",
  secondaryNeedsClock: "접힌 상태에서 보조 시간대를 보려면 아일랜드 시계를 켜세요.",
  enableIslandClock: "아일랜드 시계 켜기",
  showInBar: "아이콘 바에 세계 시계 표시",
  barRequired: "접힌 아일랜드에 시간이 표시되지 않아 세계 시계가 아이콘 바에 유지됩니다",
  addRowTitle: "시간대 추가",
  addRowCount: (count, max) => `${count} / ${max} 추가됨`,
  searchPlaceholder: "도시, 약어 또는 시간대",
  searchAriaLabel: "도시 또는 시간대 검색",
  noMatches: "일치하는 시간대가 없습니다. 도시명이나 IANA 이름을 입력해 보세요.",
  limitReached: (max) => `최대 ${max}개까지 추가할 수 있습니다. 하나를 삭제한 후 추가하세요.`,
  alreadyAdded: "추가됨",
  pinnedTag: "접힘 표시",
  labelAria: (timeZone) => `${timeZone} 짧은 라벨`,
  pinToCollapsed: (label) => `${label}을(를) 접힘 표시로 고정`,
  moveUp: (label) => `${label} 위로 이동`,
  moveDown: (label) => `${label} 아래로 이동`,
  remove: (label) => `${label} 삭제`,
};
