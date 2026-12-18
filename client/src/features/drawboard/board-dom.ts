/**
 * Styles and tiny DOM helpers for the draw board.
 * Extracted so the editor module stays about behaviour, not markup.
 */

const STYLE_ID = "drawboard-styles";

const CSS = `
.db-root{display:flex;flex-direction:column;background:#131417;color:#f1f1ef;font:13px "Geist",system-ui,-apple-system,"Segoe UI",sans-serif;height:100%;outline:none;}
.db-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 14px;background:#18191c;border-bottom:1px solid rgba(255,255,255,.08);}
.db-title{font-weight:700;letter-spacing:-.01em;margin-right:6px;max-width:30%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.db-group{display:flex;align-items:center;gap:2px;padding:3px;border:1px solid rgba(255,255,255,.09);border-radius:999px;background:#0f1012;}
.db-btn{background:transparent;color:#9ca1a9;border:0;border-radius:999px;padding:5px 12px;font:inherit;font-size:12px;cursor:pointer;line-height:1.3;white-space:nowrap;transition:background .2s cubic-bezier(.16,1,.3,1),color .2s;}
.db-btn:hover:not(:disabled){background:#292b30;color:#f1f1ef;}
.db-btn[aria-pressed="true"],.db-btn.active{background:#ffd23f;color:#131417;font-weight:600;}
.db-btn:disabled{opacity:.4;cursor:default;}
.db-select{background:#0f1012;color:#f1f1ef;border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:5px 12px;font:inherit;font-size:12px;cursor:pointer;}
.db-pitch{min-width:40px;padding:3px 9px;border-radius:999px;background:#1f2125;border:1px solid rgba(255,255,255,.1);color:#ffd23f;font-weight:600;font-variant-numeric:tabular-nums;text-align:center;}
.db-pitch:empty{visibility:hidden;}
.db-key{font-size:11px;color:#9ca1a9;padding:0 4px;white-space:nowrap;}
.db-hint{color:#6c727a;font-size:12px;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.db-canvas{display:block;flex:1;width:100%;height:100%;min-height:240px;touch-action:none;cursor:crosshair;background:#131417;}
.db-root.db-readonly .db-canvas{cursor:not-allowed;}
.db-root.db-readonly .db-hint::after{content:" · 只读";color:#ffd23f;}
`;

export function ensureStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) {
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}
