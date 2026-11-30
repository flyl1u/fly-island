export type TranslatorText = {
  label: string;
  title: string;
  subtitle: string;
  settings: string;
  closeLabel: string;
  credentialHint: string;
  provider: string;
  providers: {
    deepseek: string;
    volcengine: string;
    dashscope: string;
    moonshot: string;
    siliconflow: string;
    openai: string;
    custom: string;
    google: string;
    mymemory: string;
  };
  keylessHint: string;
  baseUrl: string;
  baseUrlHint: string;
  model: string;
  modelDefault: (model: string) => string;
  modelRequired: string;
  secret: string;
  replaceSecret: string;
  enterSecret: string;
  saveSecret: string;
  deleteSecret: string;
  shortcut: string;
  pressShortcut: string;
  shortcutHint: string;
  direction: string;
  auto: string;
  zhEn: string;
  enZh: string;
  esEn: string;
  enEs: string;
  chinese: string;
  english: string;
  spanish: string;
  bilingual: string;
  source: string;
  placeholder: string;
  paste: string;
  result: string;
  copy: string;
  copied: string;
  clearSource: string;
  loading: string;
  emptyResult: string;
  configureSecret: string;
  enterHint: string;
  translate: string;
  emptyClipboard: string;
  panelPlaceholder: string;
  emptySource: string;
  tooLong: string;
  clipboard: (text: string) => string;
};

export const zhCN: TranslatorText = {
  label: "快捷翻译",
  title: "快捷翻译",
  subtitle: "西英互译",
  settings: "翻译设置",
  closeLabel: "关闭翻译窗口",
  credentialHint: "密钥只保存在本机 Windows 凭据管理器，每个服务分开保存",
  provider: "翻译服务",
  providers: {
    deepseek: "DeepSeek",
    volcengine: "火山方舟",
    dashscope: "通义千问",
    moonshot: "Kimi",
    siliconflow: "硅基流动",
    openai: "OpenAI",
    custom: "自定义（OpenAI 兼容）",
    google: "Google 翻译（免密钥）",
    mymemory: "MyMemory（免密钥）",
  },
  keylessHint: "无需密钥，适合查单词和短句；Google 翻译在部分网络下无法访问，MyMemory 每天有免费额度，长文请用大模型服务",
  baseUrl: "接口地址",
  baseUrlHint: "OpenAI 兼容接口的地址，例如 https://example.com/v1；本机服务可用 http://localhost",
  model: "模型",
  modelDefault: (model) => `留空使用 ${model}`,
  modelRequired: "填写服务商提供的模型名称或接入点 ID",
  secret: "API 密钥",
  replaceSecret: "输入新密钥以替换",
  enterSecret: "输入 API 密钥",
  saveSecret: "保存密钥",
  deleteSecret: "删除已保存密钥",
  shortcut: "全局快捷键",
  pressShortcut: "请按下组合键…",
  shortcutHint: "点击输入框，再按新的组合键",
  direction: "翻译方向",
  auto: "自动识别",
  zhEn: "中文 → 英文",
  enZh: "英文 → 中文",
  esEn: "西班牙文 → 英文",
  enEs: "英文 → 西班牙文",
  chinese: "中文",
  english: "English",
  spanish: "西班牙文",
  bilingual: "西英互译",
  source: "原文",
  placeholder: "输入文本，或按 Tab 粘贴最新复制内容",
  paste: "粘贴最新剪贴板内容",
  result: "译文",
  copy: "复制译文",
  copied: "已复制",
  clearSource: "清空原文和译文",
  loading: "正在翻译…",
  emptyResult: "译文会显示在这里",
  configureSecret: "配置翻译服务密钥",
  enterHint: "Enter 翻译 · Shift+Enter 换行",
  translate: "翻译",
  emptyClipboard: "剪贴板中没有可粘贴的文本。",
  panelPlaceholder: "输入要翻译的文字，Enter 翻译",
  emptySource: "请输入原文，或按 Tab 填入剪贴板内容。",
  tooLong: "单次最多翻译 5000 个字符。",
  clipboard: (text) => `剪贴板：${text}`,
};

export const en: TranslatorText = {
  label: "Quick translation",
  title: "Quick translation",
  subtitle: "Spanish / English",
  settings: "Translation settings",
  closeLabel: "Close translation window",
  credentialHint: "Keys are stored only in Windows Credential Manager on this PC, one per service",
  provider: "Service",
  providers: {
    deepseek: "DeepSeek",
    volcengine: "Volcano Ark",
    dashscope: "Qwen (DashScope)",
    moonshot: "Kimi",
    siliconflow: "SiliconFlow",
    openai: "OpenAI",
    custom: "Custom (OpenAI-compatible)",
    google: "Google Translate (no key)",
    mymemory: "MyMemory (no key)",
  },
  keylessHint: "No key needed; good for words and short sentences. Google Translate is blocked on some networks and MyMemory has a daily free allowance; use a language model for long text",
  baseUrl: "Base URL",
  baseUrlHint: "Address of an OpenAI-compatible API, such as https://example.com/v1; local services may use http://localhost",
  model: "Model",
  modelDefault: (model) => `Leave empty for ${model}`,
  modelRequired: "Model name or endpoint ID from the provider",
  secret: "API key",
  replaceSecret: "Enter a new key to replace it",
  enterSecret: "Enter your API key",
  saveSecret: "Save key",
  deleteSecret: "Delete saved key",
  shortcut: "Global shortcut",
  pressShortcut: "Press a key combination…",
  shortcutHint: "Click the field, then press a new key combination",
  direction: "Direction",
  auto: "Auto-detect",
  zhEn: "Chinese → English",
  enZh: "English → Chinese",
  esEn: "Spanish → English",
  enEs: "English → Spanish",
  chinese: "Chinese",
  english: "English",
  spanish: "Spanish",
  bilingual: "Spanish / English",
  source: "Source",
  placeholder: "Enter text, or press Tab to paste the latest clipboard text",
  paste: "Paste latest clipboard text",
  result: "Translation",
  copy: "Copy translation",
  copied: "Copied",
  clearSource: "Clear source and translation",
  loading: "Translating…",
  emptyResult: "Your translation will appear here",
  configureSecret: "Set up a translation service",
  enterHint: "Enter to translate · Shift+Enter for a new line",
  translate: "Translate",
  emptyClipboard: "The clipboard has no text to paste.",
  panelPlaceholder: "Type text to translate; Enter translates",
  emptySource: "Enter source text, or press Tab to paste from the clipboard.",
  tooLong: "Translate up to 5,000 characters at a time.",
  clipboard: (text) => `Clipboard: ${text}`,
};

export const es: TranslatorText = {
  label: "Traducción rápida",
  title: "Traducción rápida",
  subtitle: "Español / inglés",
  settings: "Ajustes de traducción",
  closeLabel: "Cerrar la ventana de traducción",
  credentialHint: "Las llaves se guardan solo en el Administrador de credenciales de Windows de esta compu, una por servicio",
  provider: "Servicio",
  providers: {
    deepseek: "DeepSeek",
    volcengine: "Volcano Ark",
    dashscope: "Qwen (DashScope)",
    moonshot: "Kimi",
    siliconflow: "SiliconFlow",
    openai: "OpenAI",
    custom: "Personalizado, compatible con OpenAI",
    google: "Google Traductor, sin llave",
    mymemory: "MyMemory, sin llave",
  },
  keylessHint: "No necesita llave. Sirve para palabras y frases cortas. Google Traductor está bloqueado en algunas redes y MyMemory tiene un límite gratis por día. Para textos largos usá un modelo de lenguaje",
  baseUrl: "Dirección del servicio",
  baseUrlHint: "Dirección de una API compatible con OpenAI, por ejemplo https://example.com/v1. Los servicios locales pueden usar http://localhost",
  model: "Modelo",
  modelDefault: (model) => `Dejalo vacío para usar ${model}`,
  modelRequired: "Nombre del modelo o ID del punto de acceso que da el proveedor",
  secret: "Llave de API",
  replaceSecret: "Escribí una llave nueva para reemplazarla",
  enterSecret: "Escribí tu llave de API",
  saveSecret: "Guardar llave",
  deleteSecret: "Borrar la llave guardada",
  shortcut: "Atajo global",
  pressShortcut: "Tocá una combinación de teclas…",
  shortcutHint: "Hacé clic en el campo y tocá la nueva combinación de teclas",
  direction: "Dirección",
  auto: "Detectar solo",
  zhEn: "Chino → inglés",
  enZh: "Inglés → chino",
  esEn: "Español → inglés",
  enEs: "Inglés → español",
  chinese: "Chino",
  english: "Inglés",
  spanish: "Español",
  bilingual: "Español / inglés",
  source: "Original",
  placeholder: "Escribí el texto o tocá Tab para pegar lo último que copiaste",
  paste: "Pegar lo último que copiaste",
  result: "Traducción",
  copy: "Copiar traducción",
  copied: "Copiado",
  clearSource: "Borrar el original y la traducción",
  loading: "Traduciendo…",
  emptyResult: "La traducción aparece acá",
  configureSecret: "Configurar un servicio de traducción",
  enterHint: "Enter traduce · Shift+Enter para otra línea",
  translate: "Traducir",
  emptyClipboard: "No hay texto copiado para pegar.",
  panelPlaceholder: "Escribí el texto a traducir y tocá Enter",
  emptySource: "Escribí el texto original o tocá Tab para pegar lo que copiaste.",
  tooLong: "Podés traducir hasta 5000 caracteres por vez.",
  clipboard: (text) => `Copiado: ${text}`,
};
