export type ScrollText = {
  hint:string; noRoom:string;
  title:string; arm:string; ready:string; drag:string; automatic:string; pause:string; edit:string;
  finish:string; cancel:string; end:string; overlap:string; crop:string; resetCrop:string; applyCrop:string;
  pin:string; ocr:string; save:string; copy:string; busy:string; zoom:string; close:string; undo:string;
  width:string; color:string; fill:string; fontSize:string; text:string; cropHint:string;
  pointerPaused:string; finishHint:string; back:string; prepare:string;
};
export const zhCN:ScrollText={
  hint:"滚动页面截取更多内容",noRoom:"请缩小选区，为长截图工具栏留出位置。",
  title:"长截图",arm:"长截图",ready:"可先调整选框；在框内滚动鼠标滚轮开始采集，随后锁定范围。支持向上、向下滚动。",
  drag:"拖动工具栏",automatic:"自动向下滚动",pause:"暂停自动滚动",edit:"图片编辑",finish:"完成截图",cancel:"取消",
  pointerPaused:"鼠标已离开选区，自动滚动已停止。",
  finishHint:"完成后可裁剪、标记或保存图片。",back:"返回普通截图",prepare:"准备长截图",
  end:"页面暂时无变化，已暂停自动滚动；仍可手动滚动。",overlap:"未能可靠对齐，请向反方向慢慢回滚一点，再继续。",
  crop:"裁剪",resetCrop:"恢复完整图片",applyCrop:"应用裁剪",pin:"贴到桌面",ocr:"识别文字",save:"保存 PNG",copy:"复制文字",
  busy:"处理中…",zoom:"缩放",close:"关闭",undo:"撤销",width:"粗细",color:"颜色",fill:"填充",fontSize:"字号",text:"输入文字",
  cropHint:"拖出保留范围；拖动框内移动，拖动八个控制点调整。点击“应用裁剪”或按 Enter 确认。Ctrl + 滚轮缩放。",
};
export const en:ScrollText={
  hint:"Scroll the page to capture more",noRoom:"Make the selection smaller to leave room for scrolling capture controls.",
  title:"Scrolling capture",arm:"Scrolling capture",ready:"Adjust the selection first. Scroll inside it to start and lock the area. Both scroll directions are supported.",
  drag:"Drag toolbar",automatic:"Auto scroll down",pause:"Pause auto scroll",edit:"Edit image",finish:"Finish capture",cancel:"Cancel",
  pointerPaused:"Pointer left the selection. Automatic scrolling stopped.",
  finishHint:"Finish to crop, annotate or save the image.",back:"Back to screenshot",prepare:"Prepare scrolling capture",
  end:"No page movement detected. Auto scroll paused; manual scrolling is still available.",overlap:"Could not align reliably. Slowly scroll back a little, then continue.",
  crop:"Crop",resetCrop:"Restore full image",applyCrop:"Apply crop",pin:"Pin to desktop",ocr:"Recognize text",save:"Save PNG",copy:"Copy text",
  busy:"Working…",zoom:"Zoom",close:"Close",undo:"Undo",width:"Stroke",color:"Color",fill:"Fill",fontSize:"Font size",text:"Enter text",
  cropHint:"Drag to select an area. Move it from inside or resize its eight handles. Apply crop or press Enter to confirm. Ctrl + wheel zooms.",
};
export const es:ScrollText={
  hint:"Desplázate por la página para capturar más",noRoom:"Reduce la selección para dejar sitio a la barra de herramientas.",
  title:"Captura con desplazamiento",arm:"Captura con desplazamiento",ready:"Ajusta la selección. Desplázate dentro para iniciar la captura y fijar el área. Se admiten ambas direcciones.",
  drag:"Mover barra de herramientas",automatic:"Desplazar hacia abajo automáticamente",pause:"Pausar desplazamiento",edit:"Editar imagen",finish:"Finalizar captura",cancel:"Cancelar",
  pointerPaused:"El puntero salió del área. Se detuvo el desplazamiento automático.",
  finishHint:"Finaliza para recortar, anotar o guardar la imagen.",back:"Volver a captura normal",prepare:"Preparar captura con desplazamiento",
  end:"No se detectó movimiento. Se pausó el desplazamiento automático; puedes desplazarte manualmente.",overlap:"No se pudo alinear. Desplázate lentamente un poco hacia atrás y continúa.",
  crop:"Recortar",resetCrop:"Restaurar imagen completa",applyCrop:"Aplicar recorte",pin:"Fijar en el escritorio",ocr:"Reconocer texto",save:"Guardar PNG",copy:"Copiar texto",
  busy:"Procesando…",zoom:"Zoom",close:"Cerrar",undo:"Deshacer",width:"Grosor",color:"Color",fill:"Relleno",fontSize:"Tamaño de letra",text:"Escribir texto",
  cropHint:"Arrastra para seleccionar. Mueve el área desde dentro o cambia su tamaño con los ocho controles. Aplica el recorte o pulsa Intro. Ctrl + rueda cambia el zoom.",
};
export const ja:ScrollText={
  hint:"ページをスクロールして続きを撮影",noRoom:"選択範囲を狭くしてツールバーのスペースを確保してください。",
  title:"スクロール撮影",arm:"スクロール撮影",ready:"先に選択範囲を調整してください。範囲内でスクロールすると撮影が始まり、範囲が固定されます。上下どちらにもスクロールできます。",
  drag:"ツールバーを移動",automatic:"自動で下にスクロール",pause:"自動スクロールを一時停止",edit:"画像を編集",finish:"撮影を完了",cancel:"キャンセル",
  pointerPaused:"ポインターが選択範囲を離れたため、自動スクロールを停止しました。",
  finishHint:"完了後に切り抜き、注釈、保存ができます。",back:"通常の撮影に戻る",prepare:"スクロール撮影の準備",
  end:"ページの動きがないため自動スクロールを一時停止しました。手動でスクロールできます。",overlap:"正しく位置合わせできませんでした。少しゆっくり逆方向に戻してから続けてください。",
  crop:"切り抜き",resetCrop:"画像全体を復元",applyCrop:"切り抜きを適用",pin:"デスクトップに固定",ocr:"文字を認識",save:"PNGで保存",copy:"文字をコピー",
  busy:"処理中…",zoom:"拡大率",close:"閉じる",undo:"元に戻す",width:"太さ",color:"色",fill:"塗りつぶし",fontSize:"文字サイズ",text:"文字を入力",
  cropHint:"ドラッグして範囲を選択し、内側で移動、8つのハンドルでサイズ調整できます。適用ボタンかEnterで確定。Ctrl + ホイールで拡大縮小します。",
};
export const ko:ScrollText={
  hint:"페이지를 스크롤하여 더 캡처하세요",noRoom:"도구 모음이 표시되도록 선택 영역을 줄이세요.",
  title:"스크롤 캡처",arm:"스크롤 캡처",ready:"먼저 선택 영역을 조절하세요. 영역 안에서 스크롤하면 캡처가 시작되고 범위가 고정됩니다. 위아래 스크롤을 지원합니다.",
  drag:"도구 모음 이동",automatic:"자동으로 아래로 스크롤",pause:"자동 스크롤 일시 중지",edit:"이미지 편집",finish:"캡처 완료",cancel:"취소",
  pointerPaused:"포인터가 선택 영역을 벗어나 자동 스크롤이 중지되었습니다.",
  finishHint:"완료 후 자르기, 주석 추가 또는 저장을 할 수 있습니다.",back:"일반 캡처로 돌아가기",prepare:"스크롤 캡처 준비",
  end:"페이지 움직임이 없어 자동 스크롤을 일시 중지했습니다. 수동으로 스크롤할 수 있습니다.",overlap:"정확하게 정렬하지 못했습니다. 반대 방향으로 조금 천천히 스크롤한 후 계속하세요.",
  crop:"자르기",resetCrop:"전체 이미지 복원",applyCrop:"자르기 적용",pin:"바탕 화면에 고정",ocr:"텍스트 인식",save:"PNG 저장",copy:"텍스트 복사",
  busy:"처리 중…",zoom:"확대/축소",close:"닫기",undo:"실행 취소",width:"두께",color:"색상",fill:"채우기",fontSize:"글자 크기",text:"텍스트 입력",
  cropHint:"드래그하여 범위를 선택하세요. 내부를 드래그하여 이동하고 8개 핸들로 크기를 조절하세요. 적용 버튼이나 Enter로 확정합니다. Ctrl + 휠로 확대/축소합니다.",
};
