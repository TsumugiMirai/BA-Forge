import { toBlob, toPng } from 'html-to-image'
import { safeFileName } from './fileName'

/** Rasterize a DOM node (by id) into a 2x PNG Blob with edit chrome hidden. */
async function renderNodeBlob(nodeId: string): Promise<Blob> {
  const node = document.getElementById(nodeId)
  if (!node) throw new Error('Export element not found')
  node.classList.add('exporting')
  let blob: Blob | null
  try {
    blob = await toBlob(node, {
      pixelRatio: 2,
      cacheBust: true,
    })
  } finally {
    node.classList.remove('exporting')
  }
  if (!blob) throw new Error('Failed to render PNG image')
  return blob
}

/** Rasterize a DOM node (by id) to a PNG and trigger a download. The node's
 *  `.exporting` class hides edit-mode outlines/chrome (see card.css / log.css). */
export async function exportNodePng(nodeId: string, fileName: string, fallback: string): Promise<void> {
  const node = document.getElementById(nodeId)
  if (!node) throw new Error('Export element not found')
  node.classList.add('exporting')
  let dataUrl: string
  try {
    dataUrl = await toPng(node, {
      pixelRatio: 2,
      cacheBust: true,
    })
  } finally {
    node.classList.remove('exporting')
  }
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = `${safeFileName(fileName).trim() || fallback}.png`
  a.click()
}

/** Rasterize a DOM node (by id) to a 2x PNG and copy it to the clipboard. */
export async function copyNodePng(nodeId: string): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('Clipboard image copy is not supported in this browser')
  }
  const blobPromise = renderNodeBlob(nodeId)
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })])
  } catch {
    const blob = await blobPromise
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  }
}

/** Rasterize the unit card to a PNG and trigger a download. */
export function exportCardPng(fileName: string): Promise<void> {
  return exportNodePng('unit-card-root', fileName, 'unit-card')
}

/** Rasterize the kill-log board to a PNG and trigger a download. */
export function exportLogPng(fileName: string): Promise<void> {
  return exportNodePng('log-root', fileName, 'kill-log')
}

/** Copy the rendered unit card PNG to the system clipboard. */
export function copyCardPng(): Promise<void> {
  return copyNodePng('unit-card-root')
}

/** Copy the rendered kill-log PNG to the system clipboard. */
export function copyLogPng(): Promise<void> {
  return copyNodePng('log-root')
}
