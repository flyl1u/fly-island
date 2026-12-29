export type ExternalStorageText = {
  title: string;
  detected: string;
  askRead: string;
  yes: string;
  no: string;
  later: string;
  noHint: string;
  laterPick: string;
  laterConfirm: string;
  laterDone: (minutes: number) => string;
  waiting: string;
  idleHint: string;
  root: string;
  back: string;
  refresh: string;
  eject: string;
  openInExplorer: string;
  ejectConfirm: (name: string) => string;
  empty: string;
  /** Shown when the host stopped listing after its item cap. */
  listTruncated: string;
  folder: string;
  file: string;
  copy: string;
  cut: string;
  paste: string;
  rename: string;
  delete: string;
  open: string;
  reveal: string;
  dragOut: string;
  renamePrompt: string;
  copied: string;
  cutDone: string;
  pasted: string;
  pasteEmpty: string;
  pasteSkipped: string;
  /** Appended to the paste toast when a cut left some sources behind. */
  pastePartial: string;
  renamed: string;
  deleted: string;
  ejected: string;
  error: string;
  /** Appended to a pasted file's stem when "save as a copy" is chosen. */
  copySuffix: string;
  conflictTitle: string;
  conflictStep: (index: number, total: number) => string;
  conflictHint: string;
  conflictReplace: string;
  conflictReplaceHint: string;
  conflictSkip: string;
  conflictSkipHint: string;
  conflictCopy: string;
  conflictCopyHint: (name: string) => string;
  conflictApplyAll: (count: number) => string;
  conflictCancel: string;
  conflictOnDevice: (size: string) => string;
  /** View toggle: only the list and the icon grid. */
  view: string;
  viewList: string;
  viewIcons: string;
  upHint: string;
  sort: string;
  sortName: string;
  sortModified: string;
  sortSize: string;
  sortAsc: string;
  sortDesc: string;
  /** Device list: switching volumes, their kinds and the home page. */
  switchDevice: string;
  devices: (count: number) => string;
  backHome: string;
  rootHere: string;
  ejectAction: string;
  ejectHint: string;
  kindFlash: string;
  kindCard: string;
  kindDrive: string;
  freeOf: (free: string, total: string) => string;
  /** Delete confirmation, for the Recycle Bin and for the permanent variant. */
  deleteTitle: string;
  deleteCount: (count: number) => string;
  deleteMore: (count: number) => string;
  deleteTrashHint: string;
  deleteTrashHintShort: string;
  deleteForeverTitle: string;
  deleteForeverHint: string;
  deleteForeverHintShort: string;
  deleteToTrash: string;
  deleteForever: string;
  deleteSwitchTrash: string;
  deleteSwitchForever: string;
  deleteCancel: string;
  deleteShiftHint: string;
  purged: string;
  /** Shared confirm overlay: a plain cancel and the eject question. */
  cancel: string;
  ejectTitle: string;
  /** Opening a program already on the card is a real risk, so it asks first. */
  openRiskTitle: string;
  openRiskHint: (name: string) => string;
  openRiskAction: string;
  settings: {
    title: string;
    defaultSnooze: string;
    defaultSnoozeHint: string;
    autoOpen: string;
    autoOpenHint: string;
    maxRows: string;
    maxRowsHint: string;
    ignored: string;
    ignoredHint: string;
    clearIgnored: string;
    ignoredCount: (count: number) => string;
  };
};

export const zhCN: ExternalStorageText = {
  title: "磁盘管理",
  detected: "检测到外部存储",
  askRead: "是否读取其中的文件？",
  yes: "是",
  no: "否",
  later: "稍候提醒",
  noHint: "重新插拔前不再提醒",
  laterPick: "选择提醒时间",
  laterConfirm: "设置提醒",
  laterDone: (minutes) => `${minutes} 分钟后再次提醒`,
  waiting: "等待外部存储接入",
  idleHint: "插入 U 盘或移动硬盘后，这里会立即询问是否读取。",
  root: "根目录",
  back: "返回上级",
  refresh: "刷新",
  eject: "弹出设备",
  openInExplorer: "在资源管理器中打开",
  ejectConfirm: (name) => `弹出“${name}”？弹出后请等待系统提示再拔下设备。`,
  empty: "此文件夹为空",
  listTruncated: "仅显示前 5000 项，其余未列出",
  folder: "文件夹",
  file: "文件",
  copy: "复制",
  cut: "剪切",
  paste: "粘贴",
  rename: "重命名",
  delete: "删除",
  open: "打开",
  reveal: "在文件夹中显示",
  dragOut: "按住拖出",
  renamePrompt: "输入新名称",
  copied: "已复制到剪贴板",
  cutDone: "已剪切到剪贴板",
  pasted: "已粘贴",
  pasteEmpty: "没有可粘贴的文件",
  pasteSkipped: "同名项已按选择跳过",
  pastePartial: "部分源文件未能删除",
  renamed: "已重命名",
  deleted: "已移到回收站",
  ejected: "已弹出设备",
  error: "操作未完成，请重试。",
  copySuffix: "_副本",
  conflictTitle: "存在同名文件",
  conflictStep: (index, total) => `第 ${index} / ${total} 项`,
  conflictHint: "设备上已有同名项，请选择如何处理：",
  conflictReplace: "替换目标中的文件",
  conflictReplaceHint: "用剪贴板中的内容覆盖设备上的同名项",
  conflictSkip: "跳过该文件",
  conflictSkipHint: "保留设备上的文件，这一项不粘贴",
  conflictCopy: "作为副本保存",
  conflictCopyHint: (name) => `另存为“${name}”`,
  conflictApplyAll: (count) => `对剩余 ${count} 个同名项应用此选择`,
  conflictCancel: "取消本次粘贴",
  conflictOnDevice: (size) => `设备上 ${size}`,
  view: "查看方式",
  viewList: "列表",
  viewIcons: "图标",
  upHint: "双击空白处返回上一级，单击空白处取消选择",
  sort: "排序",
  sortName: "文件名",
  sortModified: "修改时间",
  sortSize: "文件大小",
  sortAsc: "升序",
  sortDesc: "降序",
  switchDevice: "切换外部存储",
  devices: (count) => `${count} 个设备`,
  backHome: "返回设备列表",
  rootHere: "已在根目录",
  ejectAction: "弹出",
  ejectHint: "单击选择，双击进入；弹出前需选中设备。",
  kindFlash: "U 盘",
  kindCard: "闪存卡",
  kindDrive: "移动硬盘",
  freeOf: (free, total) => `${free} 可用 / ${total}`,
  deleteTitle: "删除这些项目？",
  deleteCount: (count) => `${count} 项`,
  deleteMore: (count) => `另有 ${count} 项`,
  deleteTrashHint: "删除后可在回收站中找回。U 盘等可移动介质通常没有回收站，在那里删除会直接生效。",
  deleteTrashHintShort: "可在回收站找回",
  deleteForeverTitle: "永久删除这些项目？",
  deleteForeverHint: "永久删除无法恢复，文件不会进入回收站。",
  deleteForeverHintShort: "无法恢复，不进入回收站",
  deleteToTrash: "移到回收站",
  deleteForever: "永久删除",
  deleteSwitchTrash: "改为移到回收站",
  deleteSwitchForever: "改为永久删除",
  deleteCancel: "取消",
  deleteShiftHint: "按 Shift + Delete 永久删除",
  purged: "已永久删除",
  cancel: "取消",
  ejectTitle: "安全弹出设备",
  openRiskTitle: "打开外部存储中的程序？",
  openRiskHint: (name) => `“${name}”来自可移动介质，运行前请确认它的来源。`,
  openRiskAction: "仍然打开",
  settings: {
    title: "外部存储",
    defaultSnooze: "默认稍候时间",
    defaultSnoozeHint: "点击“稍候提醒”时预选的分钟数，取值 1 / 3 / 5 / 10 / 30。",
    autoOpen: "插入时自动展开小岛",
    autoOpenHint: "检测到新的外部存储时自动打开本页。",
    maxRows: "文件列表最多显示行数",
    maxRowsHint: "超出后列表内滚动。",
    ignored: "暂不提醒的设备",
    ignoredHint: "这些设备在重新插拔前不会再询问。",
    clearIgnored: "清除全部",
    ignoredCount: (count) => `${count} 个设备`,
  },
};

export const en: ExternalStorageText = {
  title: "Disk Management",
  detected: "External storage detected",
  askRead: "Read the files on it?",
  yes: "Yes",
  no: "No",
  later: "Remind me later",
  noHint: "No more prompts until you replug it",
  laterPick: "Choose a delay",
  laterConfirm: "Set reminder",
  laterDone: (minutes) => `Reminder in ${minutes} min`,
  waiting: "Waiting for external storage",
  idleHint: "Insert a USB drive or external disk and this page will ask whether to read it.",
  root: "Root",
  back: "Up one level",
  refresh: "Refresh",
  eject: "Eject device",
  openInExplorer: "Open in Explorer",
  ejectConfirm: (name) => `Eject “${name}”? Wait for the system's safe-removal message before unplugging.`,
  empty: "This folder is empty",
  listTruncated: "Showing the first 5000 items only",
  folder: "Folder",
  file: "File",
  copy: "Copy",
  cut: "Cut",
  paste: "Paste",
  rename: "Rename",
  delete: "Delete",
  open: "Open",
  reveal: "Show in folder",
  dragOut: "Hold and drag out",
  renamePrompt: "Enter a new name",
  copied: "Copied to clipboard",
  cutDone: "Cut to clipboard",
  pasted: "Pasted",
  pasteEmpty: "Nothing to paste",
  pasteSkipped: "Same-named items skipped as chosen",
  pastePartial: "Some source files could not be removed",
  renamed: "Renamed",
  deleted: "Moved to the Recycle Bin",
  ejected: "Device ejected",
  error: "The action did not complete. Please try again.",
  copySuffix: " - copy",
  conflictTitle: "Name already exists",
  conflictStep: (index, total) => `${index} of ${total}`,
  conflictHint: "The device already has an item with this name. Choose what to do:",
  conflictReplace: "Replace the file on the device",
  conflictReplaceHint: "Overwrite the existing item with the clipboard version",
  conflictSkip: "Skip this file",
  conflictSkipHint: "Keep the device copy and paste nothing for this item",
  conflictCopy: "Save as a copy",
  conflictCopyHint: (name) => `Saved as “${name}”`,
  conflictApplyAll: (count) => `Apply this choice to the remaining ${count} item${count === 1 ? "" : "s"}`,
  conflictCancel: "Cancel this paste",
  conflictOnDevice: (size) => `${size} on the device`,
  view: "View",
  viewList: "List",
  viewIcons: "Icons",
  upHint: "Double-click empty space to go up one level; a single click clears the selection",
  sort: "Sort",
  sortName: "Name",
  sortModified: "Date modified",
  sortSize: "Size",
  sortAsc: "Ascending",
  sortDesc: "Descending",
  switchDevice: "Switch external storage",
  devices: (count) => `${count} device${count === 1 ? "" : "s"}`,
  backHome: "Back to the device list",
  rootHere: "Already at the root",
  ejectAction: "Eject",
  ejectHint: "Click to select, double-click to open; select before ejecting.",
  kindFlash: "USB drive",
  kindCard: "Memory card",
  kindDrive: "External drive",
  freeOf: (free, total) => `${free} free of ${total}`,
  deleteTitle: "Delete these items?",
  deleteCount: (count) => `${count} item${count === 1 ? "" : "s"}`,
  deleteMore: (count) => `and ${count} more`,
  deleteTrashHint: "Deleted items can be restored from the Recycle Bin. Removable drives usually have none, so deletion there is immediate.",
  deleteTrashHintShort: "Restorable from the Recycle Bin",
  deleteForeverTitle: "Delete these items permanently?",
  deleteForeverHint: "This cannot be undone: the files skip the Recycle Bin.",
  deleteForeverHintShort: "Cannot be undone",
  deleteToTrash: "Move to Recycle Bin",
  deleteForever: "Delete permanently",
  deleteSwitchTrash: "Move to the Recycle Bin instead",
  deleteSwitchForever: "Delete permanently instead",
  deleteCancel: "Cancel",
  deleteShiftHint: "Shift + Delete deletes permanently",
  purged: "Deleted permanently",
  cancel: "Cancel",
  ejectTitle: "Eject the device safely",
  openRiskTitle: "Open a program from external storage?",
  openRiskHint: (name) => `“${name}” comes from removable media; make sure you trust where it came from.`,
  openRiskAction: "Open anyway",
  settings: {
    title: "External storage",
    defaultSnooze: "Default snooze",
    defaultSnoozeHint: "Minutes preselected when you choose “Remind me later”; one of 1 / 3 / 5 / 10 / 30.",
    autoOpen: "Expand the island on insert",
    autoOpenHint: "Open this page when a new external volume is detected.",
    maxRows: "Visible file rows",
    maxRowsHint: "Longer lists scroll inside the panel.",
    ignored: "Devices on silent",
    ignoredHint: "These devices are not asked about again until replugged.",
    clearIgnored: "Clear all",
    ignoredCount: (count) => `${count} device${count === 1 ? "" : "s"}`,
  },
};

export const es: ExternalStorageText = {
  ...en,
  title: "Gestión de discos",
  detected: "Almacenamiento externo detectado",
  askRead: "¿Leer los archivos?",
  yes: "Sí",
  no: "No",
  later: "Recordármelo después",
  noHint: "No volver a preguntar hasta volver a conectar",
  laterPick: "Elegir un plazo",
  laterConfirm: "Establecer recordatorio",
  laterDone: (minutes) => `Recordatorio en ${minutes} min`,
  waiting: "Esperando almacenamiento externo",
  idleHint: "Inserte una unidad USB o un disco externo y esta página preguntará si desea leerlo.",
  root: "Raíz",
  back: "Subir un nivel",
  refresh: "Actualizar",
  eject: "Expulsar dispositivo",
  openInExplorer: "Abrir en el explorador",
  ejectConfirm: (name) => `¿Expulsar «${name}»? Espere el aviso del sistema antes de desconectarlo.`,
  empty: "Esta carpeta está vacía",
  listTruncated: "Solo se muestran los primeros 5000 elementos",
  folder: "Carpeta",
  file: "Archivo",
  copy: "Copiar",
  cut: "Cortar",
  paste: "Pegar",
  rename: "Renombrar",
  delete: "Eliminar",
  open: "Abrir",
  reveal: "Mostrar en la carpeta",
  dragOut: "Mantener y arrastrar",
  renamePrompt: "Escriba el nuevo nombre",
  copied: "Copiado al portapapeles",
  cutDone: "Cortado al portapapeles",
  pasted: "Pegado",
  pasteEmpty: "No hay nada que pegar",
  pasteSkipped: "Elementos con el mismo nombre omitidos",
  pastePartial: "No se pudieron eliminar algunos archivos de origen",
  renamed: "Renombrado",
  deleted: "Movido a la papelera",
  ejected: "Dispositivo expulsado",
  error: "La acción no se completó. Inténtelo de nuevo.",
  copySuffix: " - copia",
  conflictTitle: "El nombre ya existe",
  conflictStep: (index, total) => `${index} de ${total}`,
  conflictHint: "El dispositivo ya tiene un elemento con este nombre. Elija qué hacer:",
  conflictReplace: "Reemplazar el archivo del dispositivo",
  conflictReplaceHint: "Sobrescribir el elemento existente con el del portapapeles",
  conflictSkip: "Omitir este archivo",
  conflictSkipHint: "Conservar el del dispositivo y no pegar este elemento",
  conflictCopy: "Guardar como copia",
  conflictCopyHint: (name) => `Se guardará como «${name}»`,
  conflictApplyAll: (count) => `Aplicar esta opción a los ${count} restantes`,
  conflictCancel: "Cancelar este pegado",
  conflictOnDevice: (size) => `${size} en el dispositivo`,
  view: "Vista",
  viewList: "Lista",
  viewIcons: "Iconos",
  upHint: "Haga doble clic en un espacio vacío para subir un nivel; un clic deselecciona",
  sort: "Ordenar",
  sortName: "Nombre",
  sortModified: "Fecha de modificación",
  sortSize: "Tamaño",
  sortAsc: "Ascendente",
  sortDesc: "Descendente",
  switchDevice: "Cambiar de almacenamiento",
  devices: (count) => `${count} dispositivo${count === 1 ? "" : "s"}`,
  backHome: "Volver a la lista de dispositivos",
  rootHere: "Ya está en la raíz",
  ejectAction: "Expulsar",
  ejectHint: "Clic para seleccionar, doble clic para abrir; seleccione antes de expulsar.",
  kindFlash: "Unidad USB",
  kindCard: "Tarjeta de memoria",
  kindDrive: "Disco externo",
  freeOf: (free, total) => `${free} libres de ${total}`,
  deleteTitle: "¿Eliminar estos elementos?",
  deleteCount: (count) => `${count} elemento${count === 1 ? "" : "s"}`,
  deleteMore: (count) => `y ${count} más`,
  deleteTrashHint: "Los elementos eliminados se pueden restaurar desde la papelera. Las unidades extraíbles suelen no tener papelera, así que allí el borrado es inmediato.",
  deleteTrashHintShort: "Se puede restaurar de la papelera",
  deleteForeverTitle: "¿Eliminar estos elementos definitivamente?",
  deleteForeverHint: "No se puede deshacer: los archivos no pasan por la papelera.",
  deleteForeverHintShort: "No se puede deshacer",
  deleteToTrash: "Mover a la papelera",
  deleteForever: "Eliminar definitivamente",
  deleteSwitchTrash: "Mover a la papelera en su lugar",
  deleteSwitchForever: "Eliminar definitivamente en su lugar",
  deleteCancel: "Cancelar",
  deleteShiftHint: "Mayús + Supr elimina definitivamente",
  purged: "Eliminado definitivamente",
  cancel: "Cancelar",
  ejectTitle: "Expulsar el dispositivo de forma segura",
  openRiskTitle: "¿Abrir un programa desde el almacenamiento externo?",
  openRiskHint: (name) => `«${name}» proviene de un medio extraíble; confirme que confía en su origen.`,
  openRiskAction: "Abrir de todos modos",
  settings: {
    ...en.settings,
    title: "Almacenamiento externo",
    defaultSnooze: "Plazo predeterminado",
    defaultSnoozeHint: "Minutos preseleccionados al elegir «Recordármelo después».",
    autoOpen: "Expandir la isla al insertar",
    autoOpenHint: "Abrir esta página al detectar un volumen externo nuevo.",
    maxRows: "Filas de archivos visibles",
    maxRowsHint: "Las listas largas se desplazan dentro del panel.",
    ignored: "Dispositivos silenciados",
    ignoredHint: "No se volverá a preguntar hasta volver a conectarlos.",
    clearIgnored: "Borrar todo",
    ignoredCount: (count) => `${count} dispositivo${count === 1 ? "" : "s"}`,
  },
};

export const ja: ExternalStorageText = {
  ...en,
  title: "ディスク管理",
  detected: "外部ストレージを検出しました",
  askRead: "ファイルを読み込みますか？",
  yes: "はい",
  no: "いいえ",
  later: "後で通知",
  noHint: "再度接続するまで通知しません",
  laterPick: "通知までの時間",
  laterConfirm: "通知を設定",
  laterDone: (minutes) => `${minutes} 分後に再通知`,
  waiting: "外部ストレージを待機中",
  idleHint: "USB メモリや外付けディスクを挿すと、読み込むかどうか確認します。",
  root: "ルート",
  back: "上位フォルダー",
  refresh: "更新",
  eject: "デバイスを取り出す",
  openInExplorer: "エクスプローラーで開く",
  ejectConfirm: (name) => `「${name}」を取り出しますか？取り出し完了の通知を待ってから接続を外してください。`,
  empty: "このフォルダーは空です",
  listTruncated: "最初の5000件のみ表示しています",
  folder: "フォルダー",
  file: "ファイル",
  copy: "コピー",
  cut: "切り取り",
  paste: "貼り付け",
  rename: "名前を変更",
  delete: "削除",
  open: "開く",
  reveal: "フォルダーで表示",
  dragOut: "長押ししてドラッグ",
  renamePrompt: "新しい名前を入力",
  copied: "クリップボードにコピーしました",
  cutDone: "クリップボードに切り取りました",
  pasted: "貼り付けました",
  pasteEmpty: "貼り付けるファイルがありません",
  pasteSkipped: "同名の項目は選択どおりスキップしました",
  pastePartial: "一部の元ファイルを削除できませんでした",
  renamed: "名前を変更しました",
  deleted: "ごみ箱へ移動しました",
  ejected: "デバイスを取り出しました",
  error: "操作を完了できませんでした。もう一度お試しください。",
  copySuffix: "_のコピー",
  conflictTitle: "同じ名前のファイルがあります",
  conflictStep: (index, total) => `${index} / ${total} 件`,
  conflictHint: "デバイスに同じ名前の項目があります。処理を選んでください：",
  conflictReplace: "デバイス側のファイルを置き換える",
  conflictReplaceHint: "クリップボードの内容で既存の項目を上書きします",
  conflictSkip: "このファイルをスキップ",
  conflictSkipHint: "デバイス側を残し、この項目は貼り付けません",
  conflictCopy: "コピーとして保存",
  conflictCopyHint: (name) => `「${name}」として保存します`,
  conflictApplyAll: (count) => `残り ${count} 件にも同じ選択を適用`,
  conflictCancel: "この貼り付けを中止",
  conflictOnDevice: (size) => `デバイス側 ${size}`,
  view: "表示",
  viewList: "一覧",
  viewIcons: "アイコン",
  upHint: "空白をダブルクリックで上の階層へ、クリックで選択解除",
  sort: "並べ替え",
  sortName: "名前",
  sortModified: "更新日時",
  sortSize: "サイズ",
  sortAsc: "昇順",
  sortDesc: "降順",
  switchDevice: "外部ストレージを切り替え",
  devices: (count) => `${count} 台`,
  backHome: "デバイス一覧に戻る",
  rootHere: "すでにルートです",
  ejectAction: "取り出す",
  ejectHint: "クリックで選択、ダブルクリックで開く。取り出し前に選択してください。",
  kindFlash: "USB メモリ",
  kindCard: "メモリーカード",
  kindDrive: "外付けドライブ",
  freeOf: (free, total) => `${free} 空き / ${total}`,
  deleteTitle: "これらの項目を削除しますか？",
  deleteCount: (count) => `${count} 件`,
  deleteMore: (count) => `ほか ${count} 件`,
  deleteTrashHint: "削除した項目はごみ箱から復元できます。USB メモリなどにはごみ箱がないため、その場では即座に削除されます。",
  deleteTrashHintShort: "ごみ箱から復元できます",
  deleteForeverTitle: "これらの項目を完全に削除しますか？",
  deleteForeverHint: "完全削除は元に戻せません。ごみ箱には入りません。",
  deleteForeverHintShort: "元に戻せません",
  deleteToTrash: "ごみ箱へ移動",
  deleteForever: "完全に削除",
  deleteSwitchTrash: "ごみ箱へ移動に変更",
  deleteSwitchForever: "完全に削除に変更",
  deleteCancel: "キャンセル",
  deleteShiftHint: "Shift + Delete で完全削除",
  purged: "完全に削除しました",
  cancel: "キャンセル",
  ejectTitle: "デバイスを安全に取り出す",
  openRiskTitle: "外部ストレージ内のプログラムを開きますか？",
  openRiskHint: (name) => `「${name}」はリムーバブルメディア内のファイルです。入手元を確認してください。`,
  openRiskAction: "開く",
  settings: {
    ...en.settings,
    title: "外部ストレージ",
    defaultSnooze: "既定の再通知時間",
    defaultSnoozeHint: "「後で通知」で事前に選ばれる分数です。",
    autoOpen: "挿入時に島を展開",
    autoOpenHint: "新しい外部ボリュームを検出したらこのページを開きます。",
    maxRows: "表示するファイル行数",
    maxRowsHint: "多い場合はパネル内でスクロールします。",
    ignored: "通知を停止したデバイス",
    ignoredHint: "再接続するまで確認しません。",
    clearIgnored: "すべて削除",
    ignoredCount: (count) => `${count} 台`,
  },
};

export const ko: ExternalStorageText = {
  ...en,
  title: "디스크 관리",
  detected: "외부 저장 장치를 감지했습니다",
  askRead: "파일을 읽을까요?",
  yes: "예",
  no: "아니요",
  later: "나중에 알림",
  noHint: "다시 꽂을 때까지 묻지 않기",
  laterPick: "알림 시간 선택",
  laterConfirm: "알림 설정",
  laterDone: (minutes) => `${minutes}분 후 다시 알림`,
  waiting: "외부 저장 장치를 기다리는 중",
  idleHint: "USB 드라이브나 외장 디스크를 꽂으면 읽기 여부를 확인합니다.",
  root: "루트",
  back: "상위 폴더",
  refresh: "새로고침",
  eject: "장치 안전하게 제거",
  openInExplorer: "탐색기에서 열기",
  ejectConfirm: (name) => `“${name}”을(를) 제거할까요? 시스템 알림이 뜬 뒤에 케이블을 뽑아 주세요.`,
  empty: "이 폴더는 비어 있습니다",
  listTruncated: "처음 5000개 항목만 표시합니다",
  folder: "폴더",
  file: "파일",
  copy: "복사",
  cut: "잘라내기",
  paste: "붙여넣기",
  rename: "이름 바꾸기",
  delete: "삭제",
  open: "열기",
  reveal: "폴더에서 표시",
  dragOut: "길게 눌러 끌기",
  renamePrompt: "새 이름을 입력하세요",
  copied: "클립보드에 복사했습니다",
  cutDone: "클립보드에 잘라냈습니다",
  pasted: "붙여넣었습니다",
  pasteEmpty: "붙여넣을 파일이 없습니다",
  pasteSkipped: "같은 이름 항목은 선택대로 건너뛰었습니다",
  pastePartial: "일부 원본 파일을 삭제하지 못했습니다",
  renamed: "이름을 바꿨습니다",
  deleted: "휴지통으로 이동했습니다",
  ejected: "장치를 제거했습니다",
  error: "작업을 완료하지 못했습니다. 다시 시도해 주세요.",
  copySuffix: " - 사본",
  conflictTitle: "같은 이름의 파일이 있습니다",
  conflictStep: (index, total) => `${index} / ${total}`,
  conflictHint: "장치에 같은 이름의 항목이 있습니다. 어떻게 할지 아래에서 선택하세요:",
  conflictReplace: "장치의 파일 바꾸기",
  conflictReplaceHint: "클립보드 내용으로 기존 항목을 덮어씁니다",
  conflictSkip: "이 파일 건너뛰기",
  conflictSkipHint: "장치의 파일을 남기고 이 항목은 붙여넣지 않습니다",
  conflictCopy: "사본으로 저장",
  conflictCopyHint: (name) => `“${name}”(으)로 저장합니다`,
  conflictApplyAll: (count) => `남은 ${count}개 항목에도 같은 선택 적용`,
  conflictCancel: "이 붙여넣기 취소",
  conflictOnDevice: (size) => `장치에 ${size}`,
  view: "보기",
  viewList: "목록",
  viewIcons: "아이콘",
  upHint: "빈 곳을 두 번 클릭하면 상위 폴더로, 한 번 클릭하면 선택 해제",
  sort: "정렬",
  sortName: "이름",
  sortModified: "수정한 날짜",
  sortSize: "크기",
  sortAsc: "오름차순",
  sortDesc: "내림차순",
  switchDevice: "외부 저장 장치 전환",
  devices: (count) => `${count}개 장치`,
  backHome: "장치 목록으로 돌아가기",
  rootHere: "이미 루트입니다",
  ejectAction: "꺼내기",
  ejectHint: "클릭해 선택, 두 번 클릭해 열기; 꺼내기 전에 선택하세요.",
  kindFlash: "USB 드라이브",
  kindCard: "메모리 카드",
  kindDrive: "외장 드라이브",
  freeOf: (free, total) => `${free} 사용 가능 / ${total}`,
  deleteTitle: "이 항목을 삭제할까요?",
  deleteCount: (count) => `${count}개`,
  deleteMore: (count) => `외 ${count}개`,
  deleteTrashHint: "삭제한 항목은 휴지통에서 복원할 수 있습니다. USB 드라이브에는 보통 휴지통이 없어 곧바로 삭제됩니다.",
  deleteTrashHintShort: "휴지통에서 복원 가능",
  deleteForeverTitle: "이 항목을 완전히 삭제할까요?",
  deleteForeverHint: "완전 삭제는 되돌릴 수 없으며 휴지통에 들어가지 않습니다.",
  deleteForeverHintShort: "되돌릴 수 없음",
  deleteToTrash: "휴지통으로 이동",
  deleteForever: "완전히 삭제",
  deleteSwitchTrash: "휴지통으로 이동으로 변경",
  deleteSwitchForever: "완전히 삭제로 변경",
  deleteCancel: "취소",
  deleteShiftHint: "Shift + Delete 로 완전 삭제",
  purged: "완전히 삭제했습니다",
  cancel: "취소",
  ejectTitle: "장치를 안전하게 제거",
  openRiskTitle: "외부 저장 장치의 프로그램을 열까요?",
  openRiskHint: (name) => `“${name}”은(는) 이동식 저장 장치의 파일입니다. 출처를 확인하세요.`,
  openRiskAction: "그래도 열기",
  settings: {
    ...en.settings,
    title: "외부 저장 장치",
    defaultSnooze: "기본 알림 간격",
    defaultSnoozeHint: "‘나중에 알림’을 선택할 때 미리 선택되는 분 단위입니다.",
    autoOpen: "삽입 시 섬 펼치기",
    autoOpenHint: "새 외부 볼륨을 감지하면 이 페이지를 엽니다.",
    maxRows: "표시할 파일 행 수",
    maxRowsHint: "목록이 길면 패널 안에서 스크롤합니다.",
    ignored: "알림을 끈 장치",
    ignoredHint: "다시 꽂을 때까지 확인하지 않습니다.",
    clearIgnored: "모두 지우기",
    ignoredCount: (count) => `${count}개 장치`,
  },
};
