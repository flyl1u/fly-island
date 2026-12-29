/** Copy for the Disk Management plugin: local disks and its external storage sub-feature. */
export type DiskBus = "nvme" | "sata" | "scsi" | "atapi" | "ata" | "usb" | "raid" | "iscsi" | "sas" | "virtual" | "unknown";

export type DiskManagementText = {
  localTab: string;
  externalTab: string;
  pendingCount: (count: number) => string;
  local: {
    title: string;
    drives: (count: number) => string;
    noDrives: string;
    noDrivesHint: string;
    hint: string;
    browseAction: string;
    openDrive: string;
    refresh: string;
    usedOf: (used: string, total: string) => string;
    usedPercent: (percent: number) => string;
    detail: (fileSystem: string, bus: string) => string;
    foldMore: (count: number) => string;
    foldLess: string;
    switchDrive: string;
    busNames: Record<DiskBus, string>;
  };
  settings: {
    localTitle: string;
    maxRows: string;
    maxRowsHint: string;
  };
  /** Search box backed by the locally installed Everything (voidtools). */
  search: {
    title: string;
    placeholder: string;
    clear: string;
    close: string;
    searching: string;
    noResults: string;
    notRunning: string;
    failed: string;
    actionFailed: string;
    results: (shown: number, total: number) => string;
    sortHint: string;
    nameColumn: string;
    modifiedColumn: string;
    sizeColumn: string;
    reveal: string;
    openRiskTitle: string;
    openRiskHint: (path: string) => string;
  };
};

const busNamesEn: Record<DiskBus, string> = {
  nvme: "NVMe", sata: "SATA", scsi: "SCSI", atapi: "ATAPI", ata: "ATA",
  usb: "USB", raid: "RAID", iscsi: "iSCSI", sas: "SAS", virtual: "Virtual", unknown: "Disk",
};

export const zhCN: DiskManagementText = {
  localTab: "本地磁盘",
  externalTab: "外部存储",
  pendingCount: (count) => `${count} 个待确认`,
  local: {
    title: "本地磁盘",
    drives: (count) => `${count} 个磁盘`,
    noDrives: "未发现本地固定磁盘",
    noDrivesHint: "外接 U 盘与移动硬盘请切换到「外部存储」查看。",
    hint: "单击选择，双击进入。",
    browseAction: "浏览文件",
    openDrive: "在资源管理器中打开",
    refresh: "刷新",
    usedOf: (used, total) => `已用 ${used} / 共 ${total}`,
    usedPercent: (percent) => `已用 ${percent}%`,
    detail: (fileSystem, bus) => `${fileSystem} · ${bus}`,
    foldMore: (count) => `展开其余 ${count} 个磁盘`,
    foldLess: "收起其余磁盘",
    switchDrive: "切换本地磁盘",
    busNames: { ...busNamesEn, virtual: "虚拟磁盘", unknown: "本地磁盘" },
  },
  settings: {
    localTitle: "本地磁盘",
    maxRows: "本地文件列表最多显示行数",
    maxRowsHint: "超出后列表内滚动。",
  },
  search: {
    title: "搜索结果",
    placeholder: "搜索全库文件（Everything）",
    clear: "清空",
    close: "关闭",
    searching: "正在搜索…",
    noResults: "没有匹配的文件",
    notRunning: "未检测到运行中的 Everything，请先启动它",
    failed: "搜索失败",
    actionFailed: "操作未完成，请重新搜索并核对文件",
    results: (shown, total) => `全库 ${total} 项 · 显示最新 ${shown} 项`,
    sortHint: "按修改时间从新到旧",
    nameColumn: "文件名称",
    modifiedColumn: "修改时间",
    sizeColumn: "大小",
    reveal: "在资源管理器中显示",
    openRiskTitle: "确认打开此文件？",
    openRiskHint: (path) => `打开“${path}”可能会运行程序。请先确认文件来源可信。`,
  },
};

export const en: DiskManagementText = {
  localTab: "Local disks",
  externalTab: "External storage",
  pendingCount: (count) => `${count} pending`,
  local: {
    title: "Local disks",
    drives: (count) => `${count} ${count === 1 ? "disk" : "disks"}`,
    noDrives: "No local fixed disks found",
    noDrivesHint: "Switch to “External storage” for USB sticks and external drives.",
    hint: "Click to select, double-click to open.",
    browseAction: "Browse files",
    openDrive: "Open in Explorer",
    refresh: "Refresh",
    usedOf: (used, total) => `${used} used of ${total}`,
    usedPercent: (percent) => `${percent}% used`,
    detail: (fileSystem, bus) => `${fileSystem} · ${bus}`,
    foldMore: (count) => `Show ${count} more ${count === 1 ? "disk" : "disks"}`,
    foldLess: "Show fewer disks",
    switchDrive: "Switch local disk",
    busNames: busNamesEn,
  },
  settings: {
    localTitle: "Local disks",
    maxRows: "Visible local file rows",
    maxRowsHint: "Longer lists scroll inside the panel.",
  },
  search: {
    title: "Results",
    placeholder: "Search all files (Everything)",
    clear: "Clear",
    close: "Close",
    searching: "Searching…",
    noResults: "No matching files",
    notRunning: "Everything is not running — start it first",
    failed: "Search failed",
    actionFailed: "Action failed. Search again and check the file",
    results: (shown, total) => `${shown} newest of ${total} hits`,
    sortHint: "Newest modified first",
    nameColumn: "Name",
    modifiedColumn: "Date modified",
    sizeColumn: "Size",
    reveal: "Show in Explorer",
    openRiskTitle: "Open this file?",
    openRiskHint: (path) => `Opening “${path}” may run a program. Check that you trust its source.`,
  },
};

export const es: DiskManagementText = {
  ...en,
  localTab: "Discos locales",
  externalTab: "Almacenamiento externo",
  pendingCount: (count) => `${count} pendientes`,
  local: {
    ...en.local,
    title: "Discos locales",
    drives: (count) => `${count} ${count === 1 ? "disco" : "discos"}`,
    noDrives: "No se encontraron discos fijos locales",
    noDrivesHint: "Cambie a «Almacenamiento externo» para ver memorias USB y discos externos.",
    hint: "Haga clic para seleccionar, doble clic para abrir.",
    browseAction: "Explorar archivos",
    openDrive: "Abrir en el explorador",
    refresh: "Actualizar",
    usedOf: (used, total) => `${used} usados de ${total}`,
    usedPercent: (percent) => `${percent}% usado`,
    detail: (fileSystem, bus) => `${fileSystem} · ${bus}`,
    foldMore: (count) => `Mostrar ${count} ${count === 1 ? "disco más" : "discos más"}`,
    foldLess: "Mostrar menos discos",
    switchDrive: "Cambiar de disco local",
    busNames: { ...busNamesEn, virtual: "Virtual", unknown: "Disco" },
  },
  settings: {
    localTitle: "Discos locales",
    maxRows: "Filas visibles de archivos locales",
    maxRowsHint: "Las listas más largas se desplazan dentro del panel.",
  },
  search: {
    title: "Resultados",
    placeholder: "Buscar en todos los archivos (Everything)",
    clear: "Borrar",
    close: "Cerrar",
    searching: "Buscando…",
    noResults: "No hay archivos coincidentes",
    notRunning: "Everything no está en ejecución; inícielo primero",
    failed: "Error en la búsqueda",
    actionFailed: "Error de operación. Vuelva a buscar y compruebe el archivo",
    results: (shown, total) => `Los ${shown} más recientes de ${total} resultados`,
    sortHint: "Más recientes primero",
    nameColumn: "Nombre",
    modifiedColumn: "Fecha de modificación",
    sizeColumn: "Tamaño",
    reveal: "Mostrar en el explorador",
    openRiskTitle: "¿Abrir este archivo?",
    openRiskHint: (path) => `Abrir «${path}» puede ejecutar un programa. Comprueba que su origen sea de confianza.`,
  },
};

export const ja: DiskManagementText = {
  ...en,
  localTab: "ローカルディスク",
  externalTab: "外部ストレージ",
  pendingCount: (count) => `${count} 件の確認待ち`,
  local: {
    ...en.local,
    title: "ローカルディスク",
    drives: (count) => `${count} 台のディスク`,
    noDrives: "ローカルの固定ディスクが見つかりません",
    noDrivesHint: "USB メモリや外付けディスクは「外部ストレージ」に切り替えてください。",
    hint: "クリックで選択、ダブルクリックで開きます。",
    browseAction: "ファイルを参照",
    openDrive: "エクスプローラーで開く",
    refresh: "更新",
    usedOf: (used, total) => `${used} / ${total} 使用中`,
    usedPercent: (percent) => `使用率 ${percent}%`,
    detail: (fileSystem, bus) => `${fileSystem} · ${bus}`,
    foldMore: (count) => `残り ${count} 台を表示`,
    foldLess: "残りを折りたたむ",
    switchDrive: "ローカルディスクを切り替え",
    busNames: { ...busNamesEn, virtual: "仮想ディスク", unknown: "ディスク" },
  },
  settings: {
    localTitle: "ローカルディスク",
    maxRows: "ローカルファイルの表示行数",
    maxRowsHint: "それ以上はパネル内でスクロールします。",
  },
  search: {
    title: "検索結果",
    placeholder: "すべてのファイルを検索（Everything）",
    clear: "クリア",
    close: "閉じる",
    searching: "検索中…",
    noResults: "一致するファイルがありません",
    notRunning: "Everything が起動していません。先に起動してください",
    failed: "検索に失敗しました",
    actionFailed: "操作できませんでした。再検索してファイルを確認してください",
    results: (shown, total) => `全体 ${total} 件中、最新 ${shown} 件`,
    sortHint: "更新日時の新しい順",
    nameColumn: "ファイル名",
    modifiedColumn: "更新日時",
    sizeColumn: "サイズ",
    reveal: "エクスプローラーで表示",
    openRiskTitle: "このファイルを開きますか？",
    openRiskHint: (path) => `「${path}」を開くとプログラムが実行される場合があります。信頼できる提供元か確認してください。`,
  },
};

export const ko: DiskManagementText = {
  ...en,
  localTab: "로컬 디스크",
  externalTab: "외부 저장 장치",
  pendingCount: (count) => `${count}건 확인 대기`,
  local: {
    ...en.local,
    title: "로컬 디스크",
    drives: (count) => `디스크 ${count}개`,
    noDrives: "로컬 고정 디스크를 찾지 못했습니다",
    noDrivesHint: "USB 드라이브나 외장 디스크는 «외부 저장 장치»에서 확인하세요.",
    hint: "클릭해 선택, 두 번 클릭해 엽니다.",
    browseAction: "파일 탐색",
    openDrive: "탐색기에서 열기",
    refresh: "새로고침",
    usedOf: (used, total) => `${total} 중 ${used} 사용`,
    usedPercent: (percent) => `${percent}% 사용`,
    detail: (fileSystem, bus) => `${fileSystem} · ${bus}`,
    foldMore: (count) => `나머지 디스크 ${count}개 펼치기`,
    foldLess: "나머지 접기",
    switchDrive: "로컬 디스크 전환",
    busNames: { ...busNamesEn, virtual: "가상 디스크", unknown: "디스크" },
  },
  settings: {
    localTitle: "로컬 디스크",
    maxRows: "로컬 파일 목록 표시 줄 수",
    maxRowsHint: "그 이상은 패널 안에서 스크롤됩니다.",
  },
  search: {
    title: "검색 결과",
    placeholder: "전체 파일 검색 (Everything)",
    clear: "지우기",
    close: "닫기",
    searching: "검색 중…",
    noResults: "일치하는 파일이 없습니다",
    notRunning: "Everything이 실행 중이 아닙니다. 먼저 실행하세요",
    failed: "검색 실패",
    actionFailed: "작업에 실패했습니다. 다시 검색하여 파일을 확인하세요",
    results: (shown, total) => `전체 ${total}건 중 최신 ${shown}건`,
    sortHint: "수정일 최신순",
    nameColumn: "이름",
    modifiedColumn: "수정한 날짜",
    sizeColumn: "크기",
    reveal: "탐색기에서 표시",
    openRiskTitle: "이 파일을 여시겠습니까?",
    openRiskHint: (path) => `“${path}”을 열면 프로그램이 실행될 수 있습니다. 신뢰할 수 있는 출처인지 확인하세요.`,
  },
};
