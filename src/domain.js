import { check } from './db.js'
export const day = 86400000,
  min = 60000
export const scopes = {
  full: 'Tam yönetim',
  wipe: 'Wipe yönetimi',
  invite: 'Davet yönetimi',
  reward: 'Ödül yönetimi',
  logs: 'Log görüntüleme',
  excuse: 'Mazeret görüntüleme',
  review: 'Şüpheli davet inceleme',
  stats: 'İstatistik görüntüleme',
}
export const states = {
  draft: 'Taslak',
  active: 'Aktif',
  scheduled: 'Planlandı',
  locked: 'Kilitli',
  paused: 'Duraklatıldı',
  settling: 'Doğrulanıyor',
  approval: 'Onay bekliyor',
  completed: 'Tamamlandı',
  deleted: 'Silindi',
  cancelled: 'İptal edildi',
  archived: 'Arşivlendi',
}
export const answers = {
  yes: 'Geliyorum',
  late: 'Geç Kalırım',
  no: 'Gelemem',
  none: 'Yanıtlamayanlar',
}
export const logs = {
  yes: 'Yeni katılım',
  late: 'Geç kalma',
  no: 'Katılamama',
  change: 'Yanıt değişikliği',
  edit: 'Yönetici düzenlemesi',
  close: 'Kapatma',
  delete: 'Silme',
  remind: 'Hatırlatma',
}
export const types = ['Full Wipe', 'Map Wipe', 'Blueprint Wipe', 'Force Wipe', 'Özel Wipe']
export const times = {
  1440: '24 saat',
  720: '12 saat',
  360: '6 saat',
  180: '3 saat',
  60: '1 saat',
  30: '30 dakika',
  0: 'Başlangıçta',
}
export const targets = {
  all: 'Katılım rolündeki herkes',
  yes: 'Geliyorum',
  late: 'Geç kalacaklar',
  none: 'Yanıtlamayanlar',
  roles: 'Özel bildirim grubu',
}
export const statuses = {
  queued: 'İşleniyor',
  pending: 'Bekliyor',
  valid: 'Geçerli',
  invalid: 'Geçersiz',
  left: 'Ayrıldı',
  review: 'Şüpheli',
  unknown: 'Bilinmeyen',
}
export const delivery = {
  waiting: 'Teslimat bekliyor',
  contact: 'İletişime geçildi',
  sent: 'Teslim edildi',
  failed: 'Teslim edilemedi',
  cancel: 'İptal edildi',
}
export const rewards = {
  money: 'Para',
  role: 'Discord rolü',
  vip: 'VIP',
  game: 'Oyun içi',
  steam: 'Steam hediye kartı',
  other: 'Özel',
}
export function can(db, g, m, scope) {
  if (!m || m.guild.id !== g) return false
  return (
    m.id === m.guild.ownerId ||
    m.permissions.has('Administrator') ||
    db
      .all('SELECT role FROM permissions WHERE guild=? AND scope IN (?,?)', g, 'full', scope)
      .some((r) => m.roles.cache.has(r.role))
  )
}
export function num(s, max = 1000000, lower = 1) {
  check(/^\d+$/.test(s) && +s >= lower && +s <= max, `${lower}–${max} arasında tam sayı girin.`)
  return +s
}
export function local(t) {
  return t
    ? new Intl.DateTimeFormat('tr-TR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Europe/Istanbul',
      })
        .format(t)
        .replace(',', '')
    : ''
}
export function parse(s) {
  const m =
    /^(\d{1,2})\s*[./,-]\s*(\d{1,2})\s*[./,-]\s*(\d{4})(?:\s+|\s*[,;T|-]\s*)(\d{1,2})[.:,/-](\d{2})$/.exec(
      s.trim(),
    )
  const pad = (v) => v.padStart(2, '0')
  check(m, 'Tarih ve saat girin. Örnek 20.12.2026 18.00')
  const [, d, mo, y, h, mi] = m.map(pad)
  const t = Date.parse(y + '-' + mo + '-' + d + 'T' + h + ':' + mi + ':00+03:00')
  check(
    t && local(t) === d + '.' + mo + '.' + y + ' ' + h + ':' + mi,
    'Geçersiz tarih veya saat. Örnek 20.12.2026 18.00',
  )
  return t
}
export function required(s) {
  check(s?.replace(/[\s\u200B-\u200D\uFEFF]/gu, ''), 'Zorunlu alan boş bırakılamaz.')
  return s.trim()
}
export function create(db, g, u, kind, source) {
  return db.tx(() => {
    db.run('INSERT OR IGNORE INTO guilds(guild) VALUES(?)', g)
    const c = source
      ? { ...source.c, receivers: [u] }
      : {
          title: '',
          color: kind === 'wipe' ? '#536B89' : '#CE422B',
          roles: [],
          banned: [],
          ...(kind === 'wipe'
            ? {
                type: types[0],
                roleGoal: true,
                changes: true,
                pings: [],
                receivers: [u],
                logs: Object.keys(logs),
                mode: 'off',
                offsets: ['60'],
                target: 'none',
                reminderRoles: [],
                route: 'channel',
              }
            : {
                age: 7,
                stay: 1440,
                limit: 1,
                min: 1,
                interval: 60,
                approval: true,
                remove: true,
                wait: false,
                early: true,
                burst: 5,
                dm: 'Ödülünüz için talep oluşturabilirsiniz.',
              }),
        }
    delete c.unpublished
    if (kind === 'wipe') {
      c.roleGoal = true
      delete c.goal
      delete c.memberCount
    }
    const id = db.run(
      'INSERT INTO events(guild,kind,owner,config,created) VALUES(?,?,?,?,?)',
      g,
      kind,
      u,
      JSON.stringify(c),
      Date.now(),
    ).lastInsertRowid
    if (source && kind === 'wipe')
      db.run('INSERT INTO artwork SELECT ?,slot,name,bytes FROM artwork WHERE event=?', id, source.id)
    if (source)
      db.run(
        'INSERT INTO rewards SELECT ?,rank,kind,description,role FROM rewards WHERE event=?',
        id,
        source.id,
      )
    db.audit(g, id, u, source ? 'Kopyalandı' : 'Taslak oluşturuldu')
    return db.event(g, id)
  })
}
export function validate(db, e, now = Date.now()) {
  const c = e.c
  check(c.title && e.start && c.channel, 'Başlık, tarih ve duyuru kanalı zorunlu.')
  if (e.kind === 'wipe') {
    check(
      c.server && c.address && types.includes(c.type) && (!c.roleGoal || c.roles.length),
      'Temel bilgilerden sunucu, adres ve katılım rolünü seçin.',
    )
    check(
      e.start > now && (!e.end || (e.end <= e.start && e.end > now)),
      'Yanıtların kapanışı şimdi ile wipe saati arasında olmalı.',
    )
    check(!['both', 'channel'].includes(c.mode) || c.log, 'Bir log kanalı seçin.')
    check(!c.offsets.length || c.target !== 'roles' || c.reminderRoles.length, 'Hatırlatma rolü seçin.')
  } else {
    check(e.end > Math.max(now, e.start), 'Bitiş tarihi başlangıçtan ve şu andan sonra olmalı.')
    check(!c.roles.some((r) => c.banned.includes(r)), 'Aynı rol hem gerekli hem yasaklı olamaz.')
    check(
      !db.get('SELECT 1 FROM rewards WHERE event=? AND rank>?', e.id, c.limit),
      'Derece ödülleri kazanan sayısını aşıyor.',
    )
    check(c.prize && c.log, 'Ödül açıklaması ve log kanalı zorunlu.')
    check(
      !db.get(
        `SELECT id FROM events WHERE guild=? AND id<>? AND kind='invite' AND state IN ('scheduled','active','paused') AND start<? AND end>?`,
        e.guild,
        e.id,
        e.end,
        e.start,
      ),
      'Başka bir yarışmayla tarih çakışması var.',
    )
  }
}
export function audience(db, e, ids, reset = true) {
  if (reset) db.run('DELETE FROM audience WHERE event=?', e.id)
  for (const u of ids) db.run('INSERT OR IGNORE INTO audience VALUES(?,?)', e.id, u)
}
export function schedule(db, e, now = Date.now()) {
  db.run("DELETE FROM jobs WHERE event=? AND state='ready'", e.id)
  for (const k of e.c.offsets)
    if (e.start - k * min >= now)
      db.run('INSERT OR IGNORE INTO jobs(event,offset,due) VALUES(?,?,?)', e.id, +k, e.start - k * min)
}
export function respond(db, e, user, actor, status, f = {}, admin = false, now = Date.now()) {
  return db.tx(() => {
    const live = db.event(e.guild, e.id)
    check(
      live?.kind === 'wipe' &&
        (live.state === 'active' || (admin && live.state === 'locked')) &&
        (admin || now < (live.end || live.start)),
      'Katılım kapalı.',
    )
    const old =
      db.get('SELECT status FROM responses WHERE event=? AND user=?', e.id, user)?.status || null
    check(!old || admin || live.c.changes, 'Yanıt değişikliği kapalı.')
    check(
      admin ||
        !live.c.roles.length ||
        db.get('SELECT 1 FROM audience WHERE event=? AND user=?', e.id, user),
      'Hedef grupta değilsiniz.',
    )
    check(
      ['yes', 'late', 'no'].includes(status) || (admin && !status && old),
      'Geçersiz işlem veya kayıt bulunamadı.',
    )
    const reason = status === 'late' || status === 'no' ? required(f.reason) : null
    const eta = status === 'late' ? required(f.eta).replace(/[.,/-]/, ':') : null,
      note = reason ? f.note || null : null
    if (eta) check(/^([01]\d|2[0-3]):[0-5]\d$/.test(eta), 'Tahmini varışı SS:DD biçiminde girin.')
    if (status)
      db.run(
        'INSERT OR REPLACE INTO responses VALUES(?,?,?,?,?,?,?)',
        e.id,
        user,
        status,
        reason,
        eta,
        note,
        now,
      )
    else db.run('DELETE FROM responses WHERE event=? AND user=?', e.id, user)
    const id = db.run(
      'INSERT INTO history(event,user,actor,old,status,reason,eta,note,at) VALUES(?,?,?,?,?,?,?,?,?)',
      e.id,
      user,
      actor,
      old,
      status,
      reason,
      eta,
      note,
      now,
    ).lastInsertRowid
    db.touch(e.id)
    if (admin) db.audit(e.guild, e.id, actor, 'Katılımcı düzenlendi', user)
    return { id, old, status, user, reason, note, eta, now }
  })
}
export function stats(db, id) {
  const s = { yes: 0, late: 0, no: 0, total: 0 }
  for (const r of db.all('SELECT status,count(*) n FROM responses WHERE event=? GROUP BY status', id)) {
    s[r.status] = r.n
    s.total += r.n
  }
  s.none = db.get(
    'SELECT count(*) n FROM audience a LEFT JOIN responses r USING(event,user) WHERE a.event=? AND r.user IS NULL',
    id,
  ).n
  const group = db.get(
    "SELECT count(*) n,count(CASE WHEN status='yes' THEN 1 END) yes FROM audience LEFT JOIN responses USING(event,user) WHERE event=?",
    id,
  )
  s.goal = group.n
  s.confirmed = group.yes
  s.rate = Math.round((100 * group.yes) / (group.n || 1))
  return s
}
export function purge(db, now = Date.now()) {
  db.tx(() => {
    for (const g of db.all('SELECT * FROM guilds'))
      for (const t of ['responses', 'history'])
        db.run(
          `UPDATE ${t} SET reason=NULL,eta=NULL,note=NULL WHERE reason IS NOT NULL AND at<=? AND event IN (SELECT id FROM events WHERE guild=?)`,
          now - g.retention * day,
          g.guild,
        )
  })
}
