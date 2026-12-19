import { Client, Events, GatewayIntentBits as Intents, Partials } from 'discord.js'
import { open } from './db.js'
import { join, leave } from './contest.js'
import { serial, worker, recover } from './scheduler.js'
import { handle } from './interactions.js'
import { code } from './discord.js'
import { syncCommands, commandCount } from './commands.js'
import { welcome } from './onboarding.js'
import { syncGuild, restorePresence, tickFeatures, deleted } from './built/features.js'

const token = process.env.DISCORD_BOT_TOKEN?.trim() || process.env.DISCORD_TOKEN
if (!token) {
  console.error('DISCORD_BOT_TOKEN eksik. .env dosyasını yapılandırın.')
  process.exit(1)
}
const client = new Client({
  intents: [
    Intents.Guilds,
    Intents.GuildMembers,
    Intents.GuildInvites,
    Intents.GuildMessages,
    Intents.MessageContent,
  ],
  partials: [Partials.GuildMember, Partials.Channel],
  allowedMentions: { parse: [] },
})
const db = open(),
  run = serial(),
  poll = worker(db, client, run)
const fail = (err) => console.error('İşlem hatası', code(err))
async function registerGuild(g) {
  try {
    await syncGuild(g)
    console.log('[Slash]', g.id, '· ticket-ayar, ticket-panel, cekilis, durum hazır.')
  } catch (err) {
    console.error('[Slash] Sunucu komutları kaydedilemedi.', g.id, code(err))
    if (process.argv.includes('--register')) process.exitCode = 1
  }
}
client.on(Events.GuildCreate, registerGuild)
client.on(Events.ChannelDelete, (ch) => {
  if (ch.guildId)
    try {
      deleted(db, ch.guildId, ch.id)
    } catch (err) {
      fail(err)
    }
})
client.once(Events.ClientReady, async () => {
  const registerOnly = process.argv.includes('--register')
  const guildId = process.env.COMMAND_GUILD_ID?.trim() || undefined
  const scope = guildId ? 'Sunucu ' + guildId : 'Global'
  console.log(
    '[Slash]',
    scope,
    '· Uygulama',
    client.application.id,
    '· Sunucu sayısı',
    client.guilds.cache.size,
  )
  try {
    if (guildId && !client.guilds.cache.has(guildId)) {
      throw Object.assign(new Error(), { code: 'GUILD_NOT_FOUND' })
    }
    const changed = await syncCommands(client.application.commands, guildId)
    console.log(
      `[Slash] ${commandCount}/${commandCount} komut doğrulandı.`,
      scope,
      '· Eklenen veya güncellenen',
      changed,
    )
  } catch (err) {
    console.error(
      '[Slash] Kayıt doğrulanamadı.',
      code(err),
      'COMMAND_GUILD_ID ve uygulama izinlerini kontrol edin.',
    )
    if (registerOnly) process.exitCode = 1
  }
  const registration = Promise.all([...client.guilds.cache.values()].map(registerGuild))
  if (registerOnly) {
    await registration
    await client.destroy()
    db.sql.close()
    return
  }
  await client.application.fetch().catch(fail)
  restorePresence(db, client)
  const rebase = (g) => run(g.id, () => recover(db, g)).catch(fail)
  for (const g of client.guilds.cache.values()) rebase(g)
  client.on(Events.GuildAvailable, rebase)
  client.on(Events.ShardResume, (shard) => {
    for (const g of client.guilds.cache.values()) if (g.shardId === shard) rebase(g)
  })
  db.tx(() => {
    for (const r of db.all(
      "SELECT n.*,e.guild FROM notifications n JOIN events e ON e.id=n.event WHERE n.state='sending'",
    )) {
      db.audit(r.guild, r.event, 'bot', 'Kesintide teslim belirsiz', r.key + ' · ' + r.target)
    }
    db.run("UPDATE notifications SET state='uncertain' WHERE state='sending'")
  })
  console.log('Rust yönetimi hazır.')
  const tick = () => {
    try {
      poll()
      tickFeatures({ ...db, serial: run }, client)
    } catch (err) {
      fail(err)
    }
  }
  tick()
  setInterval(tick, 3000)
})
client.on(Events.InteractionCreate, (i) => handle(db, i, run).catch(fail))
function membership(m, added) {
  try {
    const g = m.guild.id
    for (const { id } of db.all(
      `SELECT id FROM events WHERE guild=? AND kind='invite' AND state IN ('scheduled','active','paused','settling')`,
      g,
    )) {
      const e = db.event(g, id)
      if (added) join(db, e, m)
      else leave(db, e, m.id)
    }
  } catch (err) {
    fail(err)
  }
}
client.on(Events.GuildMemberAdd, (m) => {
  if (process.argv.includes('--register')) return
  membership(m, true)
  if (!m.pending) welcome(db, m).catch(fail)
})
client.on(Events.GuildMemberUpdate, (old, m) => {
  if (!process.argv.includes('--register') && old.pending && !m.pending) welcome(db, m).catch(fail)
})
client.on(Events.GuildMemberRemove, (m) => membership(m, false))
client.on(Events.Error, fail)
client.on(Events.ShardDisconnect, (event) => {
  if (event.code === 4014)
    console.error(
      'Developer Portal üzerinden Server Members Intent ve Message Content Intent ayarlarını etkinleştirin.',
    )
})
client.login(token).catch((err) => {
  fail(err)
  process.exitCode = 1
  client.destroy()
})
