/** Browser clipboard metadata has no visible text, so external apps receive the image. */
export function canvasClipboardHtml(snapshot: string): string {
  return `<span data-open-storyboard-canvas="${encodeURIComponent(snapshot)}"></span>`;
}

export function readCanvasClipboardHtml(html: string): string | undefined {
  const encoded = /\bdata-open-storyboard-canvas="([^"]*)"/.exec(html)?.[1];
  if (encoded === undefined) return undefined;
  try { return decodeURIComponent(encoded); } catch { return undefined; }
}
