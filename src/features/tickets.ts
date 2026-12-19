import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  OverwriteType,
  RoleSelectMenuBuilder,
  type Guild,
  type TextChannel,
  type Message,
  type MessageCreateOptions,
  type Client,
} from 'discord.js'
import type { Context, Interaction } from './features.js'

type Settings = {
  guildId: string
  panelChannelId: string
  categoryId: string
  staffRoleIds: string
  logChannelId: string | null
}
type Ticket = {
  id: number
  number: number
  guildId: string
  channelId: string
  openerId: string
  openerName: string
  createdAt: number
  answers: string
  welcomeId: string | null
}
type Line = { author: string; authorId: string; content: string; at: number; attachments: string[] }
const color = 0x9fdcff
const invalid = '15-22 haneli bir Discord ID olmalı.'
const noRole = 'En az bir yetkili rolü girin.'
const missing = 'Ticket sistemi henüz ayarlanmamış. Bir yetkiliye haber ver.'
const noChannel = 'Panel kanalı bulunamadı ya da bot oraya yazamıyor.'
const silent = { parse: [] }
const pad = (n: number) => String(n).padStart(4, '0')
export const questions = [
  ['hours', 'Rust saatin', 20, 'ör. 3500', "Rust'ta kaç saatin var?"],
  ['age', 'Yaşın', 3, 'ör. 21', 'Kaç yaşındasın?'],
  ['active', 'Aktif saatlerin', 80, 'ör. 20:00-01:00', 'Genelde hangi saatlerde aktifsin?'],
  ['clans', 'Önceki klanların', 300, 'Kısaca yaz', 'Daha önce hangi klanlarda / takımlarda oynadın?'],
  ['steam', 'Steam profil linkin', 200, 'https://steamcommunity.com/id/…', 'Steam profil linkin'],
] as const
export function ticketForm() {
  return new ModalBuilder()
    .setCustomId('jw-ticket:form')
    .setTitle('Klana katılım')
    .addComponents(
      ...questions.map(([id, label, max, hint]) =>
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId(id)
            .setLabel(label)
            .setPlaceholder(hint)
            .setMaxLength(max)
            .setRequired(true)
            .setStyle(id === 'clans' ? TextInputStyle.Paragraph : TextInputStyle.Short),
        ),
      ),
    )
}
export function formatAnswers(read: (key: string) => string) {
  return questions
    .map(([id, , , , q], n) => `**${n + 1}. ${q}**\n${read(id).trim() || '—'}`)
    .join('\n\n')
}
export function ticketName(number: number, name: string) {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' }
  const clean = name
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşü]/g, (x) => map[x])
    .replace(/[^a-z0-9]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  return 'katilim-' + pad(number) + (clean ? '-' + clean : '')
}
function button(close = false) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(close ? 'jw-ticket:close' : 'jw-ticket:open:join')
      .setLabel(close ? "Ticket'ı kapat" : "Klana katılım ticket'ı aç")
      .setEmoji(close ? '🔒' : '🎫')
      .setStyle(close ? ButtonStyle.Danger : ButtonStyle.Primary),
  )
}
export function ticketPanel() {
  return {
    embeds: [
      {
        color,
        title: '🎫 JW Public · Klana katılım',
        description:
          'Klanımıza katılmak istiyorsan butona bas. Önce kısa bir form açılır. Cevapların, sadece senin ve yetkililerin görebildiği kanala yazılır.',
      },
    ],
    components: [button()],
  }
}
function settings(db: Context, guild: string) {
  return db.get('SELECT * FROM ticket_settings WHERE guildId=?', guild) as Settings | undefined
}
function roles(s: Settings): string[] {
  return JSON.parse(s.staffRoleIds)
}
export function validation(g: Guild, s: Settings) {
  const ids = roles(s)
  if (!ids.length) return noRole
  if (
    ![s.panelChannelId, s.categoryId, ...ids, ...(s.logChannelId ? [s.logChannelId] : [])].every((x) =>
      /^\d{15,22}$/.test(x),
    )
  )
    return invalid
  if (ids.length > 10 || ids.some((id) => id === g.id || !g.roles.cache.has(id)))
    return 'Geçerli yetkili rolleri seçin.'
  return null
}
async function log(g: Guild, s: Settings | undefined, options: MessageCreateOptions) {
  if (!s?.logChannelId) return
  try {
    const ch = await g.channels.fetch(s.logChannelId)
    if (ch?.type === ChannelType.GuildText) await ch.send({ ...options, allowedMentions: silent })
  } catch {}
}
export function deleted(db: Context, guild: string, channel: string, by = "kanal Discord'dan silindi") {
  db.run(
    "UPDATE tickets SET status='closed',closedAt=?,closedByName=? WHERE guildId=? AND channelId=? AND status='open'",
    Date.now(),
    by,
    guild,
    channel,
  )
}
async function duplicate(db: Context, g: Guild, user: string) {
  const old = db.get(
    "SELECT channelId FROM tickets WHERE guildId=? AND openerId=? AND status='open'",
    g.id,
    user,
  )
  if (!old) return
  let channel
  try {
    channel = await g.channels.fetch(old.channelId, { force: true })
  } catch (err) {
    if ((err as { code: number }).code !== 10003) throw err
  }
  if (channel) return `Zaten açık bir ticket'ın var: <#${old.channelId}>`
  deleted(db, g.id, old.channelId, 'kanal silinmiş')
}
export function reason(err: unknown) {
  const e = err as { code: number; message: string }
  if (e.code === 50013)
    return 'Botun yetkisi yetmiyor: sunucuda botun rolüne "Kanalları Yönet" iznini ver ve rolü yetkili rollerinin üstüne taşı.'
  if (e.code === 10003)
    return "Kanal ya da kategori bulunamadı: ticket ayarlarındaki ID'leri kontrol et."
  if (e.code === 50001)
    return 'Bot o kanalı göremiyor: kanal izinlerinde botun rolüne Kanalı Görüntüle izni ver.'
  return String(e.message || 'Bir hata oldu, tekrar dene.')
    .replace(/(Bot |Bearer )\S+/gi, '[gizli]')
    .slice(0, 200)
}
async function openTicket(db: Context, i: Interaction, s: Settings, answers: string) {
  const g = i.guild,
    u = i.user
  const exists = await duplicate(db, g, u.id)
  if (exists) return exists
  const staff = roles(s).filter((id) => g.roles.cache.has(id) && id !== g.id)
  const number = db.get('SELECT COALESCE(MAX(number),0)+1 n FROM tickets').n as number
  const openerName = i.member.displayName || u.username
  const base = ['ViewChannel', 'SendMessages', 'ReadMessageHistory'] as const
  let ch: TextChannel | undefined
  try {
    const category = await g.channels.fetch(s.categoryId)
    if (category?.type !== ChannelType.GuildCategory) throw { code: 10003 }
    ch = await g.channels.create({
      name: ticketName(number, u.username),
      type: ChannelType.GuildText,
      parent: s.categoryId,
      topic: `Klana katılım · ${u.tag} (${u.id})`,
      permissionOverwrites: [
        { id: g.id, type: OverwriteType.Role, deny: ['ViewChannel'] },
        { id: u.id, type: OverwriteType.Member, allow: [...base, 'AttachFiles', 'EmbedLinks'] },
        ...staff.map((id) => ({
          id,
          type: OverwriteType.Role,
          allow: [...base, 'AttachFiles', 'ManageMessages'] as const,
        })),
        {
          id: i.client.user.id,
          type: OverwriteType.Member,
          allow: [...base, 'EmbedLinks', 'ManageChannels'],
        },
      ],
    })
    db.run(
      "INSERT INTO tickets(number,guildId,channelId,openerId,openerName,status,createdAt,answers) VALUES(?,?,?,?,?,'open',?,?)",
      number,
      g.id,
      ch.id,
      u.id,
      openerName,
      Date.now(),
      answers,
    )
    const welcome = await ch.send({
      content: [`<@${u.id}>`, ...staff.map((id) => `<@&${id}>`)].join(' '),
      allowedMentions: { parse: [], users: [u.id], roles: staff },
      embeds: [
        {
          color,
          title: '🎫 Klana katılım · #' + pad(number),
          description: ('Katılım formu kanal açılmadan dolduruldu.\n\n' + answers).slice(0, 4000),
          footer: { text: 'İşin bitince ya da vazgeçersen aşağıdaki butonla kapatabilirsin.' },
        },
      ],
      components: [button(true)],
    })
    db.run('UPDATE tickets SET welcomeId=? WHERE channelId=?', welcome.id, ch.id)
  } catch (err) {
    if (ch) {
      deleted(db, g.id, ch.id, 'açılış başarısız')
      await ch.delete('Ticket açılamadı').catch(() => {})
    }
    return 'Ticket açılamadı. ' + reason(err)
  }
  await log(g, s, { content: `🎫 Yeni ticket: <#${ch.id}> · ${u.tag} (${u.id})` })
  return `Ticket'ın açıldı: <#${ch.id}>`
}
function line(m: Message): Line {
  return {
    author: m.member?.displayName || m.author.displayName || m.author.username,
    authorId: m.author.id,
    content: [m.cleanContent, ...m.embeds.flatMap((e) => [e.title, e.description])]
      .filter(Boolean)
      .join('\n'),
    at: m.createdTimestamp,
    attachments: [...m.attachments.values()].map((a) => a.url),
  }
}
export async function transcript(ch: TextChannel, welcomeId: string | null) {
  const messages: Message[] = []
  let before: string | undefined
  for (let page = 0; page < 10; page++) {
    const batch = await ch.messages.fetch({ limit: 100, before, cache: false })
    messages.push(...batch.values())
    if (batch.size < 100) break
    before = batch.lastKey()
  }
  if (welcomeId && !messages.some((m) => m.id === welcomeId)) {
    try {
      const first = await ch.messages.fetch(welcomeId)
      if (messages.length === 1000) messages.pop()
      messages.push(first)
    } catch (err) {
      if ((err as { code: number }).code !== 10008) throw err
    }
  }
  return messages.reverse().map(line)
}
const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const time = (n: number) => new Date(n).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })
export function html(t: Ticket, closedAt: number, by: string, lines: Line[]) {
  const title = 'JW Public · Klana katılım #' + pad(t.number)
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>${title}</title>
 <style>body{background:#111722;color:#e5edf8;font:16px/1.55 system-ui;max-width:820px;margin:auto;padding:4vw;overflow-wrap:anywhere}h1,h2,a{color:#9fdcff}article,section{background:#1b2534;border-radius:12px;padding:18px;margin:10px 0}p{white-space:pre-wrap}small{color:#a2b7cc}</style>
 <h1>${title}</h1><section>Açan · ${esc(t.openerName)} (${t.openerId})<br>Açılış · ${time(t.createdAt)}<br>Kapanış · ${time(closedAt)}<br>Kapatan · ${esc(by)}</section>
 <h2>Başvuru formu</h2><section><p>${esc(t.answers).replace(/^\*\*(.+?)\*\*$/gm, '<b>$1</b>')}</p></section><h2>Konuşma</h2>
 ${lines
   .map(
     (m) =>
       `<article><b>${esc(m.author)}</b> <small>${esc(m.authorId)} · ${time(m.at)}</small><p>${esc(m.content)}</p>${m.attachments
         .filter((url) => url.startsWith('https://'))
         .map((url, i) => `<a rel="noreferrer" href="${esc(url)}">Ek ${i + 1}</a>`)
         .join(' ')}</article>`,
   )
   .join('')}</html>`
}
const closing = new Set<string>()
async function closeTicket(db: Context, i: Interaction, s: Settings | undefined) {
  const g = i.guild,
    ch = i.channel
  const t = db.get(
    "SELECT * FROM tickets WHERE guildId=? AND channelId=? AND status='open'",
    g.id,
    i.channelId,
  ) as Ticket | undefined
  if (!t || ch?.type !== ChannelType.GuildText || closing.has(ch.id))
    return i.reply({ flags: 64, content: 'Bu kanal açık bir ticket değil.' })
  if (
    t.openerId !== i.user.id &&
    !i.memberPermissions.has('Administrator') &&
    !(s && roles(s).some((r) => i.member.roles.cache.has(r)))
  )
    return i.reply({ flags: 64, content: "Bu ticket'ı kapatma yetkin yok." })
  closing.add(ch.id)
  try {
    await i.reply({ flags: 64, content: 'Kapatılıyor…' })
    const lines = await transcript(ch, t.welcomeId)
    const at = Date.now(),
      by = `${i.member.displayName || i.user.username} (${i.user.id})`
    if (
      !db.run(
        "UPDATE tickets SET status='closed',closedAt=?,closedByName=?,transcript=?,deleteAt=? WHERE id=? AND status='open'",
        at,
        by,
        JSON.stringify(lines),
        at + 60000,
        t.id,
      ).changes
    )
      return
    await log(g, s, {
      content: `🔒 Ticket #${pad(t.number)} kapatıldı (${t.openerName} · ${t.openerId}) · kapatan: ${by}.`,
      files: [
        { name: 'ticket-' + pad(t.number) + '.html', attachment: Buffer.from(html(t, at, by, lines)) },
      ],
    })
    await i.client.users
      .send(
        t.openerId,
        "🔒 JW Public klana katılım ticket'ın kapatıldı. Sorun olursa yeni bir ticket açabilirsin.",
      )
      .catch(() => {})
    await ch.send('🔒 Ticket kapatıldı, konuşma kaydedildi. Kanal 5 saniye içinde silinecek.')
    db.run('UPDATE tickets SET deleteAt=? WHERE id=?', Date.now() + 5000, t.id)
    setTimeout(() => cleanup(db, i.client), 5000).unref()
  } finally {
    closing.delete(ch.id)
  }
}
export function cleanup(db: Context, client: Client) {
  for (const r of db.all('SELECT * FROM tickets WHERE deleteAt<=?', Date.now())) {
    const g = client.guilds.cache.get(r.guildId)
    if (!g || closing.has(r.channelId)) continue
    db.run('UPDATE tickets SET deleteAt=? WHERE id=?', Date.now() + 60000, r.id)
    const done = () => db.run('UPDATE tickets SET deleteAt=NULL WHERE id=?', r.id)
    g.channels
      .delete(r.channelId, 'Ticket kapatıldı')
      .then(done)
      .catch((err) => {
        if (err.code === 10003) done()
        else db.audit(g.id, null, 'bot', 'Ticket kanalı silinemedi', r.channelId)
      })
  }
}
export async function ticket(db: Context, i: Interaction, action: string) {
  const g = i.guild,
    s = settings(db, g.id)
  if (action === 'jw-ticket:open:join' && i.isButton()) {
    const error = s ? await duplicate(db, g, i.user.id) : missing
    if (error) return i.reply({ flags: 64, content: error })
    return i.showModal(ticketForm())
  }
  if (i.isModalSubmit()) {
    await i.deferReply({ flags: 64 })
    if (!s) return i.editReply(missing)
    const answers = formatAnswers((id) => i.fields.getTextInputValue(id))
    return i.editReply({
      content: await db.serial('ticket-open', () => openTicket(db, i, s, answers)),
      allowedMentions: silent,
    })
  }
  if (action === 'jw-ticket:close') return closeTicket(db, i, s)
  if (!i.memberPermissions.has('ManageGuild'))
    return i.reply({ flags: 64, content: 'Sunucuyu Yönet yetkisi gerekiyor.' })
  await i.deferReply({ flags: 64 })
  if (action === 'ticket-panel') {
    if (!s) return i.editReply('Önce ticket ayarlarını kaydet.')
    try {
      const ch = await g.channels.fetch(s.panelChannelId)
      if (ch?.type !== ChannelType.GuildText) return i.editReply(noChannel)
      await ch.send(ticketPanel())
    } catch {
      return i.editReply(noChannel)
    }
    return i.editReply('Ticket paneli gönderildi.')
  }
  let next: Settings
  if (i.isChatInputCommand()) {
    const ids = Array.from(
      { length: 5 },
      (_, j) => i.options.getRole('yetkili_rol_' + (j + 1))?.id,
    ).filter(Boolean)
    next = {
      guildId: g.id,
      panelChannelId: i.options.getChannel('panel_kanali', true).id,
      categoryId: i.options.getChannel('kategori', true).id,
      staffRoleIds: JSON.stringify([...new Set(ids)]),
      logChannelId: i.options.getChannel('log_kanali')?.id || null,
    }
  } else if (i.isRoleSelectMenu() && s) next = { ...s, staffRoleIds: JSON.stringify(i.values) }
  else return i.editReply('Önce ticket ayarlarını kaydet.')
  const error = validation(g, next)
  if (error) return i.editReply(error)
  db.run(
    'INSERT OR REPLACE INTO ticket_settings VALUES(?,?,?,?,?)',
    g.id,
    next.panelChannelId,
    next.categoryId,
    next.staffRoleIds,
    next.logChannelId,
  )
  db.audit(g.id, null, i.user.id, 'Ticket ayarları kaydedildi')
  return i.editReply({
    content: 'Ticket ayarları kaydedildi. Yetkili rollerini aşağıdan değiştirebilirsin.',
    components: [
      new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId('jw-ticket:roles')
          .setMinValues(1)
          .setMaxValues(10)
          .setDefaultRoles(...roles(next))
          .setPlaceholder('Yetkili rolleri'),
      ),
    ],
  })
}
