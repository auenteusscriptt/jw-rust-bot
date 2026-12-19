import { check } from './db.js'

const slots = ['banner', 'logo']
const limit = 4 * 1024 * 1024

export function uploadDialog(e) {
  return {
    title: 'Görsel yükle',
    custom_id: 'save:' + e.id + ':upload:' + e.version,
    components: slots.map((slot) => ({
      type: 18,
      label: slot === 'banner' ? 'Banner' : 'Sunucu logosu',
      description: 'PNG, JPEG veya WebP · En fazla 4 MB. Boş bırakırsan mevcut görsel korunur.',
      component: { type: 19, custom_id: slot, required: false, min_values: 0, max_values: 1 },
    })),
  }
}

export async function readUploads(e, fields, download = fetch) {
  e.uploads = {}
  for (const slot of slots) {
    const file = fields.getUploadedFiles(slot)?.first()
    if (!file) continue
    const url = new URL(file.url)
    check(
      url.origin === 'https://cdn.discordapp.com' &&
        /^\/(?:ephemeral-)?attachments\//.test(url.pathname),
      'Discord dosyası gerekli.',
    )
    check(file.size > 0 && file.size <= limit, 'Her görsel en fazla 4 MB olabilir.')
    const response = await download(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    check(response.ok, 'Görsel indirilemedi. Yeniden yükleyin.')
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      check(size <= limit, 'Görsel çok büyük.')
      chunks.push(chunk)
    }
    const bytes = Buffer.concat(chunks)
    const sig = bytes.subarray(0, 8).toString('hex')
    const ext =
      sig === '89504e470d0a1a0a'
        ? 'png'
        : sig.startsWith('ffd8ff')
          ? 'jpg'
          : sig.startsWith('52494646') && bytes.toString('ascii', 8, 12) === 'WEBP'
            ? 'webp'
            : null
    check(ext && size === file.size, 'PNG, JPEG veya WebP dosyası seçin.')
    const name = slot + '.' + ext
    e.uploads[slot] = { name, bytes }
    e.c[slot] = 'attachment://' + name
  }
  check(Object.keys(e.uploads).length, 'Banner veya logo dosyası seçin.')
}
