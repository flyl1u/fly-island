import type { DocumentLine } from "../../features/screenshot/ocrDocument";
import { hasConfusables } from "../../features/screenshot/confusables";

/** Populate the contentEditable text panel with one block per OCR line (no HTML injection). */
export function populateOcrEditor(editor: HTMLElement, lines: readonly DocumentLine[]): void {
  editor.replaceChildren();
  for (const line of lines) {
    const row = document.createElement("div");
    row.dataset.ocrLine = String(line.id);
    let plain = "";
    const flush = () => { if (plain) { row.append(document.createTextNode(plain)); plain = ""; } };
    for (const ch of line.text) {
      if (hasConfusables(ch)) {
        flush();
        const span = document.createElement("span");
        span.className = "shot-ocr-char";
        span.textContent = ch;
        row.append(span);
      } else {
        plain += ch;
      }
    }
    flush();
    editor.append(row);
  }
}

/** Extract plain text from the contentEditable panel, preserving line breaks. */
export function readOcrEditorText(editor: HTMLElement | null): string {
  if (!editor) return "";
  const lines: string[] = [];
  for (const node of editor.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue ?? "";
      if (value) lines.push(value);
      continue;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as HTMLElement;
      if (element.tagName === "BR") {
        lines.push("");
        continue;
      }
      const text = readElementText(element);
      lines.push(text);
    }
  }
  return lines.join("\n").replace(/\r\n?/g, "\n");
}

function readElementText(element: HTMLElement): string {
  let out = "";
  const children = [...element.childNodes];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType === Node.TEXT_NODE) {
      out += child.nodeValue ?? "";
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      if (el.tagName === "BR") {
        // Ignore a single browser placeholder <br> at the end of a block.
        if (i < children.length - 1) out += "\n";
      } else {
        out += readElementText(el);
      }
    }
  }
  return out;
}

/** Return the selected text inside the OCR editor, or empty string if nothing is selected inside it. */
export function readSelectedOcrText(editor: HTMLElement | null): string {
  const selection = window.getSelection();
  if (!editor || !selection || selection.isCollapsed || selection.rangeCount === 0) return "";
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return "";
  return selection.toString().replace(/\r\n?/g, "\n");
}
