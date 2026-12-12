/**
 * Styles and tiny DOM helpers for the draw board.
 * Extracted so the editor module stays about behaviour, not markup.
 */

const STYLE_ID = "drawboard-styles";

const CSS = `
.db-root{display:flex;flex-direction:column;background:#151821;color:#e7e9ef;font:13px system-ui,-apple-system,"Segoe UI",sans-serif;height:100%;outline:none;}
.db-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:7px 10px;background:#171b24;border-bottom:1px solid #2a3140;}
.db-title{font-weight:600;margin-right:6px;max-width:30%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.db-group{display:flex;align-items:center;gap:4px;padding:2px;border:1px solid #2c3444;border-radius:8px;background:#121620;}
.db-btn{background:transparent;color:#cfd5e2;border:1px solid transparent;border-radius:6px;padding:3px 9px;font:inherit;cursor:pointer;line-height:1.3;white-space:nowrap;}
.db-btn:hover:not(:disabled){background:#242c3b;}
.db-btn[aria-pressed="true"],.db-btn.active{background:#2f3a4f;border-color:#4a5872;color:#fff;}
.db-btn:disabled{opacity:.4;cursor:default;}
.db-select{background:#121620;color:#cfd5e2;border:1px solid #2c3444;border-radius:6px;padding:3px 6px;font:inherit;}
.db-pitch{min-width:40px;padding:2px 6px;border-radius:5px;background:#232c3b;border:1px solid #37445a;color:#ffd68a;font-weight:600;font-variant-numeric:tabular-nums;text-align:center;}
.db-pitch:empty{visibility:hidden;}
.db-key{font-size:11px;color:#9fb0c9;padding:0 4px;white-space:nowrap;}
.db-hint{color:#7d8698;font-size:12px;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.db-canvas{display:block;flex:1;width:100%;height:100%;min-height:240px;touch-action:none;cursor:crosshair;}
.db-root.db-readonly .db-canvas{cursor:not-allowed;}
.db-root.db-readonly .db-hint::after{content:" · 只读";color:#ffd68a;}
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
