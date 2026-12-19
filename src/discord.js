import { createHash } from 'node:crypto'
import { check, Notice } from './db.js'
import { answers, can, logs } from './domain.js'
import { participant, eligible } from './contest.js'
import { panel, colors, btn, row, stamp, safe, publicPanel, podium } from './ui.js'
export const code = (err) => String(err?.code || err?.status || 'UNAVAILABLE').slice(0, 35)
export function friendly(err) {
  if (err instanceof Notice) return err.message
  return (
    {
      10003: 'Kanal silinmiş veya erişilemiyor.',
      10008: 'Mesaj artık mevcut değil.',
      10007: 'Üye bulunamadı.',
      50013: 'Bot izinlerini ve rol sırasını kontrol edin.',
      50001: 'Kanala erişim yok.',
      50007: 'Özel mesaj gönderilemedi.',
      429: 'Discord istek sınırına ulaşıldı. Biraz bekleyin.',
    }[code(err)] || `İşlem tamamlanamadı. Paneli yenileyin. Kod ${code(err)}`
  )
}
export async function member(g, id, fresh = false) {
  try {
    return await g.members.fetch({ user: id, force: fresh })
  } catch (err) {
    if (err.code === 10007) return null
    throw err
  }
}
export async function channel(g, id, invite = false, actor) {
  check(id, 'Önce bir kanal seçin.')
  const ch = await g.channels.fetch(id)
  check(ch && ch.guildId === g.id && [0, 5].includes(ch.type), 'Geçerli bir metin kanalı seçin.')
  check(
    ch
      .permissionsFor(g.members.me)
      ?.has([
        'ViewChannel',
        'SendMessages',
        'ReadMessageHistory',
        ...(invite ? ['CreateInstantInvite'] : []),
      ]),
    `<#${id}> kanalında botun kanalı görme, mesaj gönderme, geçmişi okuma${invite ? ' ve davet oluşturma' : ''} izinlerini kontrol edin.`,
  )
  if (actor)
    check(
      ch.permissionsFor(actor)?.has(['ViewChannel', 'SendMessages']),
      'Bu kanalda mesaj gönderme yetkiniz yok.',
    )
  return ch
}
export async function roster(g, roles = []) {
  const ids = []
  let after = '0'
  for (;;) {
    const page = await g.members.list({ after, limit: 1000 })
    for (const m of page.values())
      if (!m.user.bot && (!roles.length || roles.some((r) => m.roles.cache.has(r)))) ids.push(m.id)
    if (page.size < 1000) return ids
    after = page.last().id
  }
}
export async function counts(g) {
  check(
    g.members.me.permissions.has('ManageGuild'),
    'Davet sayaçları için Sunucuyu Yönet izni gerekiyor.',
  )
  const map = new Map([[':baseline', 0]])
  for (const inv of (await g.invites.fetch({ cache: false })).values()) {
    check(Number.isInteger(inv.uses), 'Discord davet sayılarını sağlamadı.')
    map.set(inv.code, inv.uses)
  }
  if (g.vanityURLCode) {
    const data = await g.fetchVanityData()
    check(Number.isInteger(data.uses), 'Özel davet sayacı okunamadı.')
    map.set(':vanity', data.uses)
  }
  return map
}
export async function link(db, g, e, m) {
  check(
    e.state === 'active' && Date.now() >= e.start && Date.now() < e.end && eligible(e, m),
    'Yarışma aktif değil veya katılım koşullarını sağlamıyorsunuz.',
  )
  const p = participant(db, e, m.id)
  check(!p.disqualified && !p.blocked)
  const old = db.get('SELECT code FROM links WHERE event=? AND user=?', e.id, m.id)
  if (old && (await counts(g)).has(old.code)) return old.code
  const ch = await channel(g, e.c.channel, true)
  const inv = await ch.createInvite({
    unique: true,
    maxUses: 0,
    maxAge: Math.min(604800, Math.max(60, Math.ceil((e.end - Date.now()) / 1000))),
  })
  db.tx(() => {
    db.run(
      'INSERT INTO links VALUES(?,?,?) ON CONFLICT(event,user) DO UPDATE SET code=excluded.code',
      e.id,
      m.id,
      inv.code,
    )
    db.run('INSERT OR REPLACE INTO snapshots VALUES(?,?,0)', e.id, inv.code)
    db.touch(e.id)
  })
  return inv.code
}
export async function channels(g, e, actor) {
  const c = e.c,
    ch = await channel(g, c.channel, e.kind === 'invite', actor)
  if ([c.banner, c.logo].some((x) => x?.startsWith('attachment:')))
    check(
      ch.permissionsFor(g.members.me).has('AttachFiles'),
      'Botun duyuru kanalında Dosya Ekle izni gerekiyor.',
    )
  for (const id of new Set([c.log, c.board, c.results].filter(Boolean)))
    await channel(g, id, false, actor)
  for (const id of [...c.roles, ...c.banned, ...(c.pings || []), ...(c.reminderRoles || [])])
    check(id !== g.id && g.roles.cache.has(id), 'Silinen veya geçersiz bir rol seçilmiş.')
  for (const id of c.pings || [])
    check(
      g.roles.cache.get(id).mentionable ||
        (ch.permissionsFor(g.members.me).has('MentionEveryone') &&
          ch.permissionsFor(actor).has('MentionEveryone')),
      'Seçilen rol etiketlenemiyor.',
    )
}
export async function sync(db, g, e, ping = false, now = Date.now()) {
  const payload = publicPanel(db, e, false, ping, now)
  for (const [key, id] of [
    ['message', e.c.channel],
    ['board', e.c.board],
  ]) {
    if (!id || (key === 'board' && id === e.c.channel)) continue
    const ch = await channel(g, id)
    if (e[key]) {
      try {
        await ch.messages.edit(e[key], payload)
        continue
      } catch (err) {
        if (err.code !== 10008) throw err
      }
    }
    const nonce = createHash('sha256')
      .update(`${e.guild}/${e.id}/${key}/${e[key] || ''}`)
      .digest('hex')
      .slice(0, 24)
    const sent = await ch.send({ ...payload, nonce, enforceNonce: true })
    e[key] = sent.id
    db.run(`UPDATE events SET ${key}=? WHERE id=?`, sent.id, e.id)
  }
  db.run(
    'UPDATE events SET updated=?,dirty=CASE WHEN dirty=? THEN 0 ELSE dirty END WHERE id=?',
    now,
    e.dirty,
    e.id,
  )
}
export async function once(db, e, key, target, fn) {
  if (
    !db.run(
      "INSERT OR IGNORE INTO notifications VALUES(?,?,?,'sending',?,NULL)",
      e.id,
      key,
      target,
      Date.now(),
    ).changes
  )
    return false
  let error = null
  try {
    await fn()
  } catch (err) {
    error = code(err)
  }
  db.tx(() => {
    db.run(
      'UPDATE notifications SET state=?,error=? WHERE event=? AND key=? AND target=?',
      error ? 'failed' : 'sent',
      error,
      e.id,
      key,
      target,
    )
    if (error) db.audit(e.guild, e.id, 'bot', 'Teslim edilemedi', `${key} · ${target} · ${error}`)
  })
  return !error
}
export async function logChannel(db, g, e, key, title, body) {
  if (e.c.log)
    return once(db, e, key, 'ch' + e.c.log, async () =>
      (await channel(g, e.c.log)).send(panel(title, body, [], colors.info)),
    )
}
export async function wipeLog(db, g, e, type, key, actor, r) {
  const c = e.c
  if (c.mode === 'off' || !(c.logs.includes(type) || (r?.old && c.logs.includes('change')))) return
  const title = 'Wipe React  /  ' + logs[type]
  const body = [
    `**${safe(c.title)}**   ·   ${safe(c.server)}`,
    `${actor === 'bot' ? 'Sistem' : '<@' + actor + '>'}   ·   ${stamp(Date.now())}`,
    r &&
      `<@${r.user}>  (${r.user})\n${answers[r.old] || '—'} → **${answers[r.status] || 'Kaldırıldı'}**`,
  ]
    .filter(Boolean)
    .join('\n')
  if (['channel', 'both'].includes(c.mode)) await logChannel(db, g, e, key, title, body)
  if (['dm', 'both'].includes(c.mode))
    for (const id of c.receivers) {
      await once(db, e, key, id, async () => {
        const m = await member(g, id, true)
        check(m && (can(db, g.id, m, 'wipe') || can(db, g.id, m, 'logs') || can(db, g.id, m, 'excuse')))
        const details =
          r?.reason && can(db, g.id, m, 'excuse')
            ? `\n**Mazeret**  ${safe(r.reason)}\n${safe(r.note)}  ${r.eta || ''}`
            : ''
        await m.send(panel(title, body + details, [], colors.info))
      })
    }
}
export async function remind(db, g, e, key, manual = false) {
  const { c, id } = e,
    target = manual ? 'none' : c.target
  let users
  if (target === 'roles') users = await roster(g, c.reminderRoles)
  else if (target === 'all')
    users = db.all('SELECT user FROM audience WHERE event=?', id).map((x) => x.user)
  else if (target === 'none')
    users = db
      .all(
        'SELECT a.user FROM audience a LEFT JOIN responses r USING(event,user) WHERE a.event=? AND r.user IS NULL',
        id,
      )
      .map((r) => r.user)
  else
    users = db
      .all('SELECT user FROM responses WHERE event=? AND status=?', id, target)
      .map((r) => r.user)
  if (target === 'none' && c.roles.length) {
    const current = new Set(await roster(g, c.roles))
    users = users.filter((id) => current.has(id))
  }
  if (!users.length) return 0
  const body = `**${safe(c.title)}**  ·  ${safe(c.server)}\n${stamp(e.start)}  •  ${stamp(e.start, 'R')}\n[Katılım paneli](https://discord.com/channels/${g.id}/${c.channel}/${e.message})`
  if (!manual && c.route === 'dm') {
    for (const user of users)
      await once(db, e, key, user, async () =>
        (await member(g, user)).send(panel('Wipe hatırlatması', body)),
      )
  } else
    for (let i = 0; i < users.length; i += 40) {
      const ids = users.slice(i, i + 40)
      await once(db, e, key, 'ch' + i, async () => {
        const msg = panel('Wipe hatırlatması', body + '\n' + ids.map((u) => `<@${u}>`).join(' '))
        msg.allowedMentions.users = ids
        await (await channel(g, c.channel)).send(msg)
      })
    }
  await wipeLog(db, g, e, 'remind', 'log' + key, 'bot')
  return users.length
}
export function rewardRole(db, g, id) {
  const role = g.roles.cache.get(id)
  check(
    role?.editable &&
      !role.managed &&
      id !== g.id &&
      !role.permissions.any([
        'Administrator',
        'ManageRoles',
        'ManageGuild',
        'ManageChannels',
        'ManageWebhooks',
        'BanMembers',
        'KickMembers',
        'ModerateMembers',
      ]) &&
      !db.get('SELECT 1 FROM permissions WHERE guild=? AND role=?', g.id, id),
    'Ödül rolü silinmiş, yönetici izinli veya botun rolünden yukarıda.',
  )
  return role
}
export async function deliver(db, g, e) {
  const list = db.all(
    'SELECT w.*,r.description,r.role FROM winners w LEFT JOIN rewards r USING(event,rank) WHERE w.event=? ORDER BY rank',
    e.id,
  )
  const controls = row(
    btn('results:' + e.id, 'Etkinlik Sonuçları'),
    btn('claim:' + e.id, 'Ödül Talep Et', 1),
  )
  const payload = panel(
    '' + safe(e.c.title) + ' · Sonuçlar',
    list.length ? podium(list.slice(0, 15)) : 'Minimum koşulu sağlayan yarışmacı yok.',
    [controls],
    colors.gold,
  )
  await once(db, e, 'results', 'public', async () =>
    (await channel(g, e.c.results || e.c.channel)).send(payload),
  )
  for (const w of list) {
    const body = `**${safe(e.c.title)}**  ·  ${w.rank}. sıra  ·  ${w.score} puan\n${safe(w.description || e.c.prize)}\n\n${safe(e.c.dm)}`
    await once(db, e, 'winner', w.user, async () =>
      (await member(g, w.user)).send(panel('Tebrikler!', body, [controls], colors.gold)),
    )
    if (
      db.get("SELECT state FROM notifications WHERE event=? AND key='winner' AND target=?", e.id, w.user)
        ?.state !== 'sent'
    )
      await logChannel(
        db,
        g,
        e,
        'dmfail' + w.user,
        'Kazanana ulaşılamadı',
        `<@${w.user}> için DM kaydını kontrol edin.`,
      )
    if (w.role && w.status === 'waiting') {
      await once(db, e, 'role', w.user, async () => {
        const role = rewardRole(db, g, w.role),
          m = await member(g, w.user, true)
        if (!m.roles.cache.has(role.id)) await m.roles.add(role, 'Davet yarışması ödülü')
      })
      const sent =
        db.get("SELECT state FROM notifications WHERE event=? AND key='role' AND target=?", e.id, w.user)
          ?.state === 'sent'
      db.run(
        'UPDATE winners SET status=? WHERE event=? AND user=?',
        sent ? 'sent' : 'failed',
        e.id,
        w.user,
      )
    }
  }
  e.state = 'archived'
  db.save(e, 'bot', 'Yarışma arşivlendi')
}
