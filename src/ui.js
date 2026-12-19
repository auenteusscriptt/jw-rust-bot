import { escapeMarkdown } from 'discord.js'
import { states, answers, stats } from './domain.js'
import { ranking } from './contest.js'
export const colors = {
  rust: 0x536b89,
  ok: 0x22c55e,
  warn: 0xf59e0b,
  error: 0xef4444,
  info: 0x3b82f6,
  idle: 0x6b7280,
  gold: 0xf5c542,
}
export const safe = (s, n = 400) =>
  escapeMarkdown(
    String(s ?? '')
      .replaceAll('@', '@​')
      .replaceAll('<', '‹'),
  ).slice(0, n)
export const stamp = (t, f = 'F') => (t ? `<t:${Math.floor(t / 1000)}:${f}>` : '—')
export const text = (content) => ({ type: 10, content })
export const btn = (custom_id, label, style = 2, disabled = false) => ({
  type: 2,
  custom_id,
  label,
  style,
  disabled,
})
export const row = (...components) => ({ type: 1, components: components.filter(Boolean) })
export const menu = (custom_id, placeholder, items, multi = false, defaults = []) =>
  row({
    type: 3,
    custom_id,
    placeholder,
    min_values: multi ? 0 : 1,
    max_values: multi ? Object.keys(items).length : 1,
    options: Object.entries(items).map(([value, label]) => ({
      value,
      label: label.slice(0, 98),
      default: defaults.includes(value),
    })),
  })
export const pick = (custom_id, placeholder, type = 5, max = 1, min = 1, defaults = []) =>
  row({
    type,
    custom_id,
    placeholder,
    min_values: min,
    max_values: max,
    ...(type === 8 ? { channel_types: [0, 5] } : {}),
    ...(defaults.length
      ? {
          default_values: defaults.map((id) => ({
            id,
            type: { 5: 'user', 6: 'role', 8: 'channel' }[type],
          })),
        }
      : {}),
  })
export function panel(title, body, controls = [], color = colors.rust, media = {}) {
  const heading = text('## ' + title)
  const components = [
    media.banner && { type: 12, items: [{ media: { url: media.banner } }] },
    media.logo
      ? { type: 9, components: [heading], accessory: { type: 11, media: { url: media.logo } } }
      : heading,
    { type: 14, spacing: 1 },
    text(body || 'Henüz kayıt yok.'),
  ].filter(Boolean)
  return {
    flags: 32768,
    allowedMentions: { parse: [] },
    components: [
      { type: 17, accent_color: media.color ? parseInt(media.color.slice(1), 16) : color, components },
      ...controls.filter(Boolean),
    ],
  }
}
export function modal(custom_id, title, fields) {
  return {
    custom_id,
    title,
    components: fields.map(([id, label, value, max = 100, optional = false, placeholder]) => ({
      type: 18,
      label,
      component: {
        type: 4,
        custom_id: id,
        style: max > 120 ? 2 : 1,
        max_length: max,
        required: !optional,
        ...(value !== '' && value != null ? { value: String(value) } : {}),
        placeholder,
      },
    })),
  }
}
export function page(items, index, route, size = 7) {
  const count = Math.max(1, Math.ceil(items.length / size)),
    p = Math.max(0, Math.min(+index || 0, count - 1))
  return {
    part: items.slice(p * size, (p + 1) * size),
    offset: p * size,
    bar:
      count > 1 &&
      row(
        btn(p ? route + (p - 1) : 'firstDisabled', '‹ Önceki', 2, !p),
        btn('pageDisabled', `${p + 1} / ${count}`, 2, true),
        btn(route + (p + 1), 'Sonraki ›', 2, p === count - 1),
      ),
  }
}
export const nav = (back, refresh) =>
  row(
    back && back !== 'home' && btn(back, '‹ Geri'),
    btn('home', 'Ana menü'),
    refresh && refresh !== back && refresh !== 'home' && btn(refresh, 'Yenile'),
    btn('dismiss', 'Kapat'),
  )
export function podium(rows, offset = 0) {
  return (
    rows
      .map(
        (r, i) =>
          `${['🥇', '🥈', '🥉'][i + offset] || '**' + (i + offset + 1) + '.**'}  <@${r.user}>   ·   **${r.score}** puan`,
      )
      .join('\n') || 'Henüz katılımcı yok.'
  )
}
export function publicPanel(db, e, preview = false, ping = false, now = Date.now()) {
  const { c, id } = e
  if (e.kind === 'wipe') {
    const s = stats(db, id),
      pct = Math.min(100, Math.floor((100 * s.confirmed) / (s.goal || 1))),
      bars = Math.round((pct / 100) * 12)
    const closed = !preview && (e.state !== 'active' || now >= (e.end || e.start))
    const msg = panel(
      safe(c.title || 'Wipe React', 110),
      [
        ping && c.pings.map((r) => `<@&${r}>`).join(' '),
        `**${safe(c.server)}**  ·  ${c.type}  ·  ${states[e.state]}`,
        `**Wipe**   ${stamp(e.start)}  ·  ${stamp(e.start, 'R')}${e.end ? '\n-# Yanıtlar ' + stamp(e.end, 'f') + ' tarihinde kapanır.' : ''}`,
        `**Adres**   ${safe(c.address)}`,
        safe(c.description),
        '\n### Katılım',
        `**${s.yes}** Geliyorum    ·    **${s.late}** Geç kalırım    ·    **${s.no}** Gelemem`,
        `**${s.none}** yanıt bekleniyor   ·   ${s.total} yanıt alındı`,
        `\n**${s.confirmed} / ${s.goal}** kesin katılım  ·  **%${pct}**\n${'━'.repeat(bars)}${'─'.repeat(12 - bars)}`,
        closed ? 'Yanıtlar kapalı.' : '-# Katılım durumunuzu aşağıdan seçin.',
      ]
        .filter(Boolean)
        .join('\n'),
      [
        row(
          ...['yes', 'late', 'no'].map((s, i) =>
            btn(`reply:${id}:${s}`, answers[s], [1, 2, 2][i], closed || preview),
          ),
        ),
        row(
          btn('list:' + id, 'Katılım listesi', 2, preview),
          btn('edit:' + id, 'Düzenle', 2, preview),
          btn('manage:' + id, 'Ayarlar', 2, preview),
        ),
      ],
      colors.rust,
      c,
    )
    if ([c.banner, c.logo].some((x) => x?.startsWith('attachment:'))) {
      msg.files = db
        .all('SELECT name,bytes FROM artwork WHERE event=?', id)
        .map((r) => ({ name: r.name, attachment: Buffer.from(r.bytes) }))
      msg.attachments = []
    } else if (!preview && e.message) msg.attachments = []
    if (ping) msg.allowedMentions.roles = c.pings
    return msg
  }
  const rows = ranking(db, e),
    counts = Object.fromEntries(
      db
        .all('SELECT status,count(*) n FROM records WHERE event=? GROUP BY status', id)
        .map((r) => [r.status, r.n]),
    )
  const prizes = db.all('SELECT * FROM rewards WHERE event=? AND rank<=3 ORDER BY rank', id)
  const controls = ['link', 'mine', 'rank', 'rules', 'refresh'].map((a, i) =>
    btn(
      a + ':' + id,
      ['Davet Oluştur', 'İstatistiklerim', 'Sıralama', 'Kurallar', 'Yenile'][i],
      i === 0 ? 1 : 2,
      preview || (!i && e.state !== 'active'),
    ),
  )
  return panel(
    '' + safe(c.title || 'Davet yarışması', 110),
    [
      `**${states[e.state]}**   ·   ${rows.length} katılımcı`,
      safe(c.description),
      `${stamp(e.start, 'f')} → ${stamp(e.end, 'f')}\n-# Bitiş ${stamp(e.end, 'R')}   •   En az ${c.min} puan`,
      '### Ödüller',
      safe(c.prize, 300),
      ...prizes.map((r) => `**${r.rank}.** ${safe(r.description, 100)}`),
      '### Liderlik tablosu',
      podium(rows.slice(0, 5)),
      `\n${counts.valid || 0} geçerli   ·   ${counts.pending || 0} bekliyor   ·   ${counts.invalid || 0} geçersiz\n-# ${counts.unknown || 0} bilinmeyen   •   ${counts.review || 0} incelemede   •   Güncelleme ${stamp(now, 'R')}`,
    ]
      .filter(Boolean)
      .join('\n'),
    [row(...controls.slice(0, 2)), row(...controls.slice(2))],
    colors.gold,
    c,
  )
}
export function csv(name, rows) {
  const escape = (x) => {
    let s = String(x ?? '')
    if (/^[\s]*[=+@-]|^[\r\n\t]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return {
    files: [
      {
        name: name + '.csv',
        attachment: Buffer.from('\uFEFF' + rows.map((r) => r.map(escape).join(';')).join('\r\n')),
      },
    ],
  }
}
