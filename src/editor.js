import { check } from './db.js'
import { isIP } from 'node:net'
import {
  targets,
  logs,
  times,
  types,
  num,
  local,
  parse,
  required,
  validate,
  schedule,
  audience,
} from './domain.js'
import { panel, row, btn, menu, pick, safe, stamp, nav } from './ui.js'
import { channel, roster, wipeLog, channels } from './discord.js'
const toggles = {
  changes: 'Yanıt değişikliği',
  remove: 'Ayrılınca puanı sil',
  wait: 'Bitişte süreyi bekle',
  approval: 'Kazanan onayı',
  early: 'Puana erken ulaşan',
}
const choices = {
  mode: { off: 'Kapalı', dm: 'Özel mesaj', channel: 'Kanal', both: 'DM ve kanal' },
  type: Object.fromEntries(types.map((x) => [x, x])),
  offsets: times,
  logs,
  target: targets,
  route: { dm: 'Özel mesaj', channel: 'Duyuru kanalı' },
}
export function editor(e, key = 'main') {
  const { id, kind, c } = e,
    w = kind === 'wipe',
    draft = e.state === 'draft'
  const form = (k, name) => btn(`form:${id}:${k}`, name)
  const tab = (k, name) => btn(`tab:${id}:${k}`, name)
  const cfg = (k) => `cfg:${id}:${key}:${k}`
  const toggle = (k) => btn(cfg(k), toggles[k] + (c[k] ? ' · Açık' : ' · Kapalı'), c[k] ? 1 : 2)
  const select = (k, name, multi = false) => menu(cfg(k), name, choices[k], multi, multi ? c[k] : [c[k]])
  const roles = (k, name) => pick(cfg(k), name, 6, 10, 0, c[k])
  const ch = (k, name) => pick(cfg(k), name, 8, 1, 1, c[k] ? [c[k]] : [])
  const view = (title, body, ...controls) =>
    panel(title, body, [...controls, nav('edit:' + id, `tab:${id}:${key}`)])
  if (w && key === 'notify')
    return view(
      'Hatırlatmalar',
      '**Hatırlatma**  ·  Varsayılan olarak katılım rolünde henüz yanıt vermeyenlere gider. Zaman seçimini temizlersen otomatik gönderim kapanır.\n**İlk duyuru**  ·  Aşağıdaki isteğe bağlı roller yalnız yayın anında etiketlenir.',
      select('offsets', 'Hatırlatma zamanları', true),
      select('target', 'Hedef kitle'),
      c.target === 'roles' && roles('reminderRoles', 'Özel bildirim grubunu seç'),
      select('route', 'Teslim kanalı'),
      draft && roles('pings', 'İlk duyuruda etiketlenecek roller (isteğe bağlı)'),
    )
  if (w && key === 'log')
    return view(
      'Log ayarları',
      'Herkese açık kanallarda mahremiyet riski vardır. Kanal loglarında mazeretler gizlenir. DM ayrıntıları yalnızca mazeret yetkisi olan alıcılara gider.',
      select('mode', 'Log hedefi'),
      ch('log', 'Log kanalı'),
      pick(cfg('receivers'), 'DM alıcıları', 5, 10, 0, c.receivers),
      select('logs', 'Kaydedilecek işlemler', true),
    )
  if (w && key === 'access')
    return view(
      'Katılım izinleri',
      'Hedef, seçilen rollerdeki benzersiz oyuncu sayısıdır. Listeyi güncellemek için rolleri yeniden seçin.',
      pick(cfg('roles'), 'Katılım rolü', 6, 10, 1, c.roles),
      row(toggle('changes'), btn('permissions', 'Yetkili roller')),
    )
  if (!w && key === 'security')
    return view(
      'Güvenlik',
      `Hesap yaşı **${c.age} gün**  ·  Üyelik **${c.stay} dk**\nYoğunluk eşiği **${c.burst || 'Kapalı'} / dk**\nİlk düğme kapalıysa süreyi tamamlayanların puanı kalır. Bekleme kapalıysa bitişte süresi dolmayan kayıtlar elenir. Erken puan kuralı kapalıysa yarışmaya önce katılan kazanır. Yayın sonrası kurallar sabittir.`,
      roles('roles', 'Gerekli roller'),
      roles('banned', 'Yasaklı roller'),
      row(form('security', 'Süreler ve yoğunluk'), toggle('remove'), toggle('wait')),
      row(toggle('approval'), toggle('early')),
    )
  if (!w && key === 'channels')
    return view(
      'Kanal ayarları',
      'Duyuru ve log kanalı zorunludur. Diğerleri boşsa duyuru kanalı kullanılır. Yayın sonrası yalnızca silinen kanalların yerine yenisini seçebilirsiniz.',
      ch('channel', 'Duyuru kanalı'),
      ch('board', 'Liderlik tablosu'),
      ch('log', 'Özel log kanalı'),
      ch('results', 'Kazanan duyurusu'),
    )
  return panel(
    w ? 'JW Rust  /  Wipe' : 'Davet yarışması',
    [
      `**${safe(c.title) || 'Başlık gerekli'}**  ·  #${id}`,
      `${stamp(e.start, 'f')}${w ? '' : ' → ' + stamp(e.end, 'f')}  ·  ${c.channel ? '<#' + c.channel + '>' : 'Kanal seçin'}`,
      w
        ? `${safe(c.server) || 'Sunucu gerekli'}  ·  ${c.type}\nKatılım  ·  ${c.roles.map((r) => `<@&${r}>`).join(' ') || 'Temel bilgilerden rol seçin'} ${c.memberCount != null ? ' · ' + c.memberCount + ' oyuncu' : ''}`
        : `${c.limit} kazanan   ·   En az ${c.min} puan   ·   ${safe(c.prize, 100) || 'Ödül gerekli'}`,
      w
        ? '-# ' +
          (c.offsets.length
            ? 'Bildirim  ·  ' + targets[c.target] + '  /  ' + c.offsets.map((t) => times[t]).join(', ')
            : 'Otomatik hatırlatmalar kapalı')
        : '',
      draft ? 'Taslak otomatik kaydedilir.' : 'Kaydettiğiniz değişiklikler mevcut duyuruya uygulanır.',
    ].join('\n'),
    [
      row(
        form('basic', w ? 'Temel Bilgiler' : 'Etkinlik Bilgileri'),
        form('date', w ? 'Tarih ve Saat' : 'Tarih Ayarları'),
        form('style', 'Görünüm'),
        w && form('upload', 'Görsel yükle'),
      ),
      w
        ? row(
            tab('notify', 'Bildirimler'),
            tab('log', 'Log Ayarları'),
            tab('access', 'Katılım izinleri'),
          )
        : row(
            form('prize', 'Ödül Ayarları'),
            tab('security', 'Güvenlik'),
            tab('channels', 'Kanal Ayarları'),
            form('notify', 'Bildirimler'),
          ),
      w ? select('type', 'Wipe türü') : row(btn('rewards:' + id, 'Derece ödülleri')),
      w && ch('channel', 'Paylaşılacak kanal'),
      row(
        btn('preview:' + id, 'Önizleme'),
        draft && btn('publish:' + id, w ? 'Yayınla' : 'Etkinliği Başlat', 1),
        draft && btn('ask:' + id + ':cancel', 'İptal', 4),
      ),
      nav('manage:' + id, 'edit:' + id),
    ],
  )
}
export function fields(e, k) {
  const { c, kind } = e,
    w = kind === 'wipe'
  const group = {
    basic: [
      'Temel bilgiler',
      [
        ['title', 'Etkinlik adı', c.title, 70],
        ...(w
          ? [
              ['server', 'Rust sunucusu', c.server, 80],
              ['address', 'IP veya bağlantı adresi', c.address, 140],
            ]
          : []),
        ['description', 'Açıklama', c.description, 400, true],
      ],
    ],
    date: [
      'Tarih ve saat',
      [
        [
          'start',
          w ? 'Wipe tarihi ve saati' : 'Başlangıç',
          local(e.start),
          26,
          false,
          '20.12.2026 18.00',
        ],
        [
          'end',
          w ? 'Yanıtları erken kapat (isteğe bağlı)' : 'Bitiş',
          local(e.end),
          26,
          w,
          w ? 'Boşsa wipe başlayınca kapanır' : '20.12.2026 18.00',
        ],
      ],
    ],
    style: [
      'Görünüm',
      [
        ['color', 'Tema rengi', c.color, 7],
        [
          'banner',
          'Banner bağlantısı (silmek için -)',
          c.banner?.startsWith('attachment:') ? '' : c.banner,
          500,
          true,
        ],
        ...(w
          ? [
              [
                'logo',
                'Logo bağlantısı (silmek için -)',
                c.logo?.startsWith('attachment:') ? '' : c.logo,
                500,
                true,
              ],
            ]
          : []),
      ],
    ],
    security: [
      'Doğrulama',
      [
        ['age', 'Minimum hesap yaşı (gün)', c.age, 4],
        ['stay', 'Minimum üyelik (dakika)', c.stay, 6],
        ['burst', 'Dakikadaki giriş eşiği (0 kapatır)', c.burst, 4],
      ],
    ],
    prize: [
      'Ödül ayarları',
      [
        ['prize', 'Genel ödül açıklaması', c.prize, 300],
        ['limit', 'Kazanan sayısı', c.limit, 5],
        ['min', 'Minimum davet puanı', c.min, 6],
      ],
    ],
    notify: [
      'Bildirimler',
      [
        ['dm', 'Kazanan DM metni', c.dm, 400],
        ['interval', 'Tablo güncelleme aralığı (10–3600 sn)', c.interval, 4],
      ],
    ],
  }
  check(Object.hasOwn(group, k) && (!w || ['basic', 'date', 'style'].includes(k)), 'Geçersiz form.')
  return group[k]
}
export function read(i, items) {
  return Object.fromEntries(
    items.map(([id, , , max, optional]) => {
      const value = i.fields.getTextInputValue(id).trim()
      check(value.length <= max, 'Metin çok uzun.')
      return [id, optional ? value : required(value)]
    }),
  )
}
export function applyForm(e, k, data, now = Date.now()) {
  const c = e.c
  if (k === 'date') {
    const start = parse(data.start),
      end = data.end ? parse(data.end) : null
    if (e.kind === 'invite') {
      check(end > Math.max(now, start), 'Bitiş tarihi geçersiz.')
      if (e.state !== 'draft')
        check(
          local(start) === local(e.start) && end >= e.end,
          'Yayımlanan yarışmanın yalnızca bitiş tarihini uzatabilirsiniz.',
        )
    } else
      check(start > now && (!end || (end > now && end <= start)), 'Wipe ve yanıt süresini kontrol edin.')
    if (e.kind === 'wipe' || e.state === 'draft') e.start = start
    e.end = end
    return
  }
  if (k === 'basic' && e.kind === 'wipe') {
    delete data.goal
    const a = data.address.replace(/^steam:\/\/connect\//i, '')
    const url = /^https?:\/\//i.test(a) ? a : 'http://' + a
    check(!/[\s<>@]/.test(url) && URL.canParse(url), 'Geçerli bir IP, alan adı veya bağlantı girin.')
    const { hostname, port } = new URL(url)
    check(
      (isIP(hostname.replace(/[\[\]]/g, '')) ||
        (hostname.includes('.') &&
          hostname.split('.').every((s) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i.test(s)))) &&
        port !== '0',
      'Sunucu adresi veya port geçersiz.',
    )
  }
  if (k === 'security') {
    data.age = num(data.age, 3650, 0)
    data.stay = num(data.stay, 525600)
    data.burst = num(data.burst, 1000, 0)
  }
  if (k === 'style') {
    for (const slot of ['banner', 'logo'])
      if (c[slot]?.startsWith('attachment:') && !data[slot]) delete data[slot]
    for (const slot of ['banner', 'logo']) if (data[slot] === '-') data[slot] = ''
    for (const s of [data.banner, data.logo])
      if (s)
        check(
          /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>]*)?$/i.test(s) && URL.canParse(s),
          'Geçerli bir HTTPS görsel adresi girin.',
        )
    check(/^#[a-f\d]{6}$/i.test(data.color), 'Renk #CE422B biçiminde olmalı.')
  }
  if (k === 'prize') {
    data.limit = num(data.limit, 99999)
    data.min = num(data.min)
  }
  if (k === 'notify') data.interval = num(data.interval, 3600, 10)
  Object.assign(c, data)
}
export async function configure(g, e, m, k, values) {
  const c = e.c,
    v = values?.[0],
    w = e.kind === 'wipe'
  const keys = w
    ? [
        'changes',
        'mode',
        'logs',
        'log',
        'receivers',
        'offsets',
        'target',
        'route',
        'pings',
        'reminderRoles',
        'roles',
        'type',
        'channel',
      ]
    : ['roles', 'banned', 'remove', 'wait', 'approval', 'early', 'channel', 'log', 'board', 'results']
  check(keys.includes(k), 'Bilinmeyen ayar.')
  if (['channel', 'board', 'log', 'results'].includes(k)) {
    if (e.state !== 'draft' && ['channel', 'board'].includes(k) && c[k] && c[k] !== v) {
      let old
      try {
        old = await g.channels.fetch(c[k])
      } catch (err) {
        if (err.code !== 10003) throw err
      }
      check(!old, 'Mevcut mesaj taşınamaz. Yalnızca silinen kanallar değiştirilebilir.')
    }
    await channel(g, v, !w && k === 'channel', m)
    c[k] = v
  } else if (Object.hasOwn(toggles, k)) c[k] = !c[k]
  else if (['roles', 'banned', 'pings', 'reminderRoles'].includes(k)) {
    check(
      values.every((id) => id !== g.id && g.roles.cache.has(id)),
      'Geçersiz rol.',
    )
    if (w && k === 'roles') {
      check(values.length, 'Katılım rolü seçin.')
      if (!c.roleGoal) c.target = 'none'
      c.roleGoal = true
      delete c.goal
    }
    c[k] = values
  } else if (k === 'receivers') c.receivers = values.length ? values : [e.owner]
  else {
    check(
      values.every((x) => Object.hasOwn(choices[k], x)),
      'Geçersiz seçim.',
    )
    c[k] = ['logs', 'offsets'].includes(k) ? values : v
    if (k === 'target' && v === 'roles' && !c.reminderRoles.length) c.reminderRoles = [...c.roles]
  }
}
export async function persist(db, g, e, m, key) {
  const live = e.state !== 'draft',
    w = e.kind === 'wipe'
  check(
    !live || ['scheduled', 'active', 'paused', 'locked'].includes(e.state),
    'Etkinlik değişikliklere kapalı.',
  )
  if (live && !w)
    check(
      !['security', 'roles', 'banned', 'remove', 'wait', 'early'].includes(key),
      'Yayımlanan yarışmanın doğrulama ve eşitlik kuralları sabittir.',
    )
  if (live) {
    validate(db, e, w && key !== 'date' ? Math.min(Date.now(), (e.end || e.start) - 1) : Date.now())
    await channels(g, e, m)
  }
  const ids = w && ['roles', 'basic'].includes(key) ? await roster(g, e.c.roles) : null
  db.tx(() => {
    if (ids) {
      check(!live || ids.length, 'Katılım rolünde oyuncu bulunamadı.')
      audience(db, e, ids)
      e.c.memberCount = ids.length
    }
    if (key === 'style' || key === 'upload')
      for (const slot of ['banner', 'logo']) {
        const file = e.uploads?.[slot]
        if (file)
          db.run('INSERT OR REPLACE INTO artwork VALUES(?,?,?,?)', e.id, slot, file.name, file.bytes)
        else if (!e.c[slot]?.startsWith('attachment:'))
          db.run('DELETE FROM artwork WHERE event=? AND slot=?', e.id, slot)
      }
    if (live && w && ['offsets', 'date'].includes(key)) schedule(db, e)
    db.save(e, m.id, 'Ayar güncellendi', key)
  })
  if (w && live) await wipeLog(db, g, e, 'edit', 'edit' + e.version, m.id)
}
