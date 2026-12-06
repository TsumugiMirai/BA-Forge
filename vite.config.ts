import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/** folders of game pictures kept as PNG in the repository (other tools read
 *  them); the built site gets a WebP copy of each, which src/assets.ts asks for */
const PNG_FOLDERS = ['icons', 'chrome', 'weapons', 'ammo', 'flags', 'specs', 'options', 'thumbnails']

/** every file under `dir` (sorted, so the build stamp is stable) */
async function allFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await allFiles(path)))
    else out.push(path)
  }
  return out
}

async function pngFiles(dir: string): Promise<string[]> {
  return (await allFiles(dir)).filter((f) => f.toLowerCase().endsWith('.png'))
}

/**
 * What the published site needs besides the bundle, made in dist/ only:
 * - a WebP copy of every game picture (a fifth of the size);
 * - the Chinese texts with English filled in where the game has none
 *   (data/localization/chi-full.json), so Chinese pages load one file;
 * - the service worker (sw.js) stamped with this build, so a new deploy
 *   replaces what browsers keep.
 */
function publishedFiles(): Plugin {
  let outDir = 'dist'
  return {
    name: 'ba-forge-published-files',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    async closeBundle() {
      const { default: sharp } = await import('sharp')
      const files = (await Promise.all(PNG_FOLDERS.map((f) => pngFiles(join(outDir, 'assets', f))))).flat()
      let next = 0
      const work = async () => {
        while (next < files.length) {
          const file = files[next++]!
          // gradients of the card chrome: plain lossy; silhouettes and icons:
          // near-lossless keeps their edges crisp
          const chrome = file.includes(`${join('assets', 'chrome')}`)
          await sharp(file)
            .webp(chrome ? { quality: 90, alphaQuality: 100 } : { nearLossless: true, quality: 60 })
            .toFile(`${file.slice(0, -4)}.webp`)
        }
      }
      await Promise.all(Array.from({ length: 8 }, work))

      const loc = join(outDir, 'data', 'localization')
      const chi = JSON.parse(await readFile(join(loc, 'chi.json'), 'utf8')) as Record<string, string>
      const eng = JSON.parse(await readFile(join(loc, 'eng.json'), 'utf8')) as Record<string, string>
      const full: Record<string, string> = { ...eng }
      for (const [key, value] of Object.entries(chi)) if (typeof value === 'string' && value.trim() !== '') full[key] = value
      await writeFile(join(loc, 'chi-full.json'), JSON.stringify(full))

      // the stamp changes with anything published (code, data, pictures)
      const sw = join(outDir, 'sw.js')
      const hash = createHash('sha256')
      for (const file of await allFiles(outDir)) {
        if (file === sw) continue
        hash.update(file.slice(outDir.length)).update(await readFile(file))
      }
      const build = hash.digest('hex').slice(0, 12)
      await writeFile(sw, (await readFile(sw, 'utf8')).replace('__BUILD__', build))
      console.log(`published files: ${files.length} WebP copies, chi-full.json, sw.js ${build}`)
    },
  }
}

// base must match the GitHub Pages project path (https://<user>.github.io/BA-Forge/)
export default defineConfig({
  plugins: [react(), publishedFiles()],
  base: '/BA-Forge/',
})
