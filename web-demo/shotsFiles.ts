// The file shelf of the README screenshots: a photo with its thumbnail and three files with
// Explorer-style icons, drawn here so the screenshots carry no Windows artwork.
const svg = (size: number, body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${body}</svg>`)}`;

/** A page with a folded corner and a coloured badge, the way Explorer draws a document. */
const documentIcon = (badge: string, label: string, lines: string) => svg(64,
  '<path d="M14 4h26l14 14v40a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="#fff" stroke="#c9ccd3" stroke-width="1.2"/>'
  + '<path d="M40 4v12a2 2 0 0 0 2 2h12" fill="#eef0f4" stroke="#c9ccd3" stroke-width="1.2"/>'
  + lines
  + `<rect x="4" y="34" width="30" height="18" rx="3" fill="${badge}"/>`
  + `<text x="19" y="47.2" font-family="Segoe UI, Arial, sans-serif" font-size="10" font-weight="700" fill="#fff" text-anchor="middle">${label}</text>`);

const ROWS = '<rect x="38" y="28" width="12" height="2.4" rx="1.2" fill="#d5d8de"/><rect x="38" y="35" width="12" height="2.4" rx="1.2" fill="#d5d8de"/><rect x="38" y="42" width="12" height="2.4" rx="1.2" fill="#d5d8de"/>';
const GRID = '<path d="M36 26h14v20H36z" fill="none" stroke="#9fd3b4" stroke-width="1.4"/><path d="M36 32.6h14M36 39.3h14M43 26v20" stroke="#9fd3b4" stroke-width="1.4"/>';

const ICONS: Record<string, string> = {
  pdf: documentIcon("#d93a32", "PDF", ROWS),
  xlsx: documentIcon("#1d7a45", "XLS", GRID),
  folder: svg(64,
    '<path d="M4 14a4 4 0 0 1 4-4h15l6 6h27a4 4 0 0 1 4 4v4H4Z" fill="#e9a825"/>'
    + '<rect x="4" y="20" width="56" height="36" rx="4" fill="#ffc83d"/><rect x="4" y="20" width="56" height="4" fill="#ffd970"/>'),
};

const PHOTO = svg(100,
  '<defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#2b2f6b"/><stop offset=".55" stop-color="#d0607a"/><stop offset="1" stop-color="#f6b26b"/></linearGradient></defs>'
  + '<rect width="100" height="100" fill="url(#s)"/><circle cx="50" cy="64" r="15" fill="#ffd9a0"/>'
  + '<path d="M0 72 L22 56 L38 66 L58 50 L80 64 L100 54 V100 H0Z" fill="#1f1b3d"/><path d="M0 84 Q30 76 60 84 T100 82 V100 H0Z" fill="#14122b"/>');

const NAMES = {
  zh: ["晚霞.jpg", "季度报告.pdf", "年度预算.xlsx", "项目资料"],
  en: ["Sunset.jpg", "Quarterly report.pdf", "Budget 2027.xlsx", "Project files"],
};
const SIZES = [3_214_000, 1_468_006, 86_200, 0];
const KINDS = ["photo", "pdf", "xlsx", "folder"];

export function shotsShelf(language: "zh" | "en") {
  const now = Date.now();
  return {
    items: NAMES[language].map((name, index) => ({
      id: `f${index}`, name, path: `D:\\Shelf\\${name}`, isDir: index === 3, size: SIZES[index],
      addedAt: now - 120_000, pinned: index === 1, missing: false, unreachable: false,
    })),
  };
}

export const shotsShelfIcon = (id: unknown) => ICONS[KINDS[Number(String(id).slice(1))]] ?? null;
export const shotsShelfThumbnail = (id: unknown) => (id === "f0" ? PHOTO : null);
export const shotsClipboardIcons = { pdf: ICONS.pdf, xlsx: ICONS.xlsx, folder: ICONS.folder, photo: PHOTO };
