import { formatTodoIconCount, MAX_TODO_SVG_BYTES } from "./todoIconSettings.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const COUNT_MARK = "data-todo-count";
const DRAWING_ELEMENTS = new Set(["g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "text", "tspan", "title", "desc"]);
const DRAWING_ATTRIBUTES = new Set([
  "viewBox", "width", "height", "preserveAspectRatio", "transform",
  "x", "y", "x1", "y1", "x2", "y2", "dx", "dy", "rx", "ry", "r", "cx", "cy", "d", "points",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width",
  "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "opacity",
  "font-size", "font-weight", "font-style", "font-family", "text-anchor", "dominant-baseline", "letter-spacing",
]);
const LOCAL_PAINT = /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d.,%+\-\s]+\))$/i;

/** Validate the static drawing before it can be serialized into an isolated image. */
export function parseTodoSvg(source: string) {
  if (!source || source.length > MAX_TODO_SVG_BYTES || new TextEncoder().encode(source).byteLength > MAX_TODO_SVG_BYTES
    || /<!DOCTYPE/i.test(source)) return null;
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const svg = document.documentElement;
  if (svg.tagName !== "svg" || svg.namespaceURI !== SVG_NS || document.querySelector("parsererror")
    || [...document.childNodes].some((node) => node.nodeType === Node.PROCESSING_INSTRUCTION_NODE)) return null;

  const viewBox = svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (!viewBox || viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0) return null;

  let count: Element | null = null;
  for (const element of [svg, ...svg.querySelectorAll("*")]) {
    if (element.namespaceURI !== SVG_NS || (element !== svg && !DRAWING_ELEMENTS.has(element.tagName))) return null;
    for (const { name, value, namespaceURI } of element.attributes) {
      if (element === svg && name === "xmlns" && namespaceURI === XMLNS_NS && value === SVG_NS) continue;
      if (namespaceURI !== null) return null;
      if (name === COUNT_MARK) {
        if (count || element.tagName !== "text" || value !== "true" || element.childElementCount > 0) return null;
        count = element;
      } else if (!DRAWING_ATTRIBUTES.has(name)
        || ((name === "fill" || name === "stroke") && !LOCAL_PAINT.test(value.trim()))) return null;
    }
    if ([...element.childNodes].some((node) => node.nodeType === Node.PROCESSING_INSTRUCTION_NODE)) return null;
  }
  return count ? svg : null;
}

export function todoSvgImage(template: ReturnType<typeof parseTodoSvg>, remaining: number) {
  if (!template) return null;
  const svg = template.cloneNode(true) as Element;
  const count = svg.querySelector(`text[${COUNT_MARK}]`);
  if (!count) return null;
  count.textContent = formatTodoIconCount(remaining);
  const source = new XMLSerializer().serializeToString(svg);
  return `data:image/svg+xml,${encodeURIComponent(source)}`;
}
