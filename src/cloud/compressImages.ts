// Shrink embedded images before a card goes to the online library: imported
// portraits are 816×550 PNG data URLs (often 0.5–1 MB each), which would make
// the shared library slow to load. Large PNG/JPEG/BMP data URLs are re-encoded
// as WebP (transparency kept) when that is smaller; everything else is kept.

const MIN_CHARS = 150_000
const WEBP_QUALITY = 0.9
// Arsenal silhouettes (`icon`, 416×216) are small, but every library and
// specialization listing downloads them all: from this size they are
// re-encoded too (a white silhouette PNG of ~18k characters becomes ~9k; the
// alpha channel stays lossless, so the edges stay clean)
const ICON_MIN_CHARS = 12_000

async function toWebp(dataUrl: string): Promise<string> {
  try {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return dataUrl
    ctx.drawImage(img, 0, 0)
    const webp = canvas.toDataURL('image/webp', WEBP_QUALITY)
    return webp.startsWith('data:image/webp') && webp.length < dataUrl.length ? webp : dataUrl
  } catch {
    return dataUrl
  }
}

function shouldCompress(s: string, min: number): boolean {
  return s.length >= min && /^data:image\/(png|jpeg|jpg|bmp);/i.test(s)
}

/** Deep copy of `value` with large embedded raster images re-encoded
 *  (`key`: the property the value is under; icons go from a smaller size). */
export async function compressCardImages<T>(value: T, key = ''): Promise<T> {
  if (typeof value === 'string') {
    const icon = key === 'icon'
    return (shouldCompress(value, icon ? ICON_MIN_CHARS : MIN_CHARS)
      ? await toWebp(value)
      : value) as T
  }
  if (Array.isArray(value)) return (await Promise.all(value.map((v) => compressCardImages(v)))) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      out[k] = await compressCardImages(v, k)
    return out as T
  }
  return value
}
