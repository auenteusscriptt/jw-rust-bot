import test from 'node:test'
import assert from 'node:assert/strict'
import { Collection, ChannelType } from 'discord.js'
import { open } from '../src/db.js'
import { serial } from '../src/scheduler.js'
import { handleFeature, guildCommands, restorePresence, tickFeatures } from '../src/built/features.js'
import {
  ticketForm,
  ticketName,
  ticketPanel,
  formatAnswers,
  reason,
  validation,
  transcript,
  deleted,
  cleanup,
} from '../src/built/tickets.js'
import { sample } from '../src/built/giveaways.js'

const id = (n) => String(1000000000000000n + BigInt(n))
function fixture() {
  const db = { ...open(':memory:'), serial: serial() }
  const user = { id: id(1), tag: 'ÖĞÜT', username: 'ÖĞÜT' }
  const log = [],
    posts = [],
    replies = [],
    rooms = [],
    dms = [],
    presence = []
  const channels = new Map()
  const panel = {
    id: id(2),
    type: 0,
    send: async (payload) => {
      posts.push(payload)
      return { id: id(99) }
    },
    permissionsFor: () => ({ has: () => true }),
    messages: { edit: async (_, p) => posts.push(p) },
  }
  channels.set(panel.id, panel)
  channels.set(id(3), { type: ChannelType.GuildCategory })
  channels.set(id(5), { type: 0, send: async (p) => log.push(p) })
  const guild = {
    id: id(0),
    available: true,
    roles: { cache: new Map([[id(4), {}]]) },
    members: { me: {}, list: async () => new Collection([[user.id, member]]) },
    channels: {
      fetch: async (id) => channels.get(id),
      delete: async (id) => channels.delete(id),
      create: async (options) => {
        const ch = {
          id: id(10 + rooms.length),
          type: 0,
          options,
          send: async (payload) => {
            posts.push(payload)
            return { id: id(77) }
          },
          messages: {
            fetch: async () =>
              new Collection([
                [
                  id(77),
                  {
                    id: id(77),
                    cleanContent: '@Öğüt <script>',
                    author: user,
                    embeds: [{ title: 'Başlık', description: 'Deneme' }],
                    attachments: new Map(),
                    createdTimestamp: 123,
                  },
                ],
              ]),
          },
        }
        rooms.push(ch)
        channels.set(ch.id, ch)
        return ch
      },
    },
  }
  const member = { id: user.id, displayName: 'Üye', user, roles: { cache: new Map() } }
  const client = {
    user: { id: id(6), setPresence: (p) => presence.push(p) },
    application: { owner: { id: user.id } },
    guilds: { cache: new Map([[guild.id, guild]]) },
    users: { send: async (...p) => dms.push(p) },
  }
  function interaction(action, extra = {}) {
    const i = {
      commandName: action.includes(':') ? undefined : action,
      client,
      guild,
      guildId: guild.id,
      user,
      member,
      channelId: panel.id,
      channel: panel,
      memberPermissions: { has: () => true },
      options: {
        getChannel: (key) =>
          ({ panel_kanali: panel, kategori: { id: id(3) }, log_kanali: { id: id(5) } })[key],
        getRole: (key) => (key === 'yetkili_rol_1' ? { id: id(4) } : null),
        getString: () => 'VIP',
        getInteger: (k) => (k === 'dakika' ? 10 : 1),
      },
      fields: { getTextInputValue: () => '<script>alert(1)</script>' },
      isChatInputCommand: () => !action.includes(':'),
      isButton: () => true,
      isRoleSelectMenu: () => false,
      isStringSelectMenu: () => false,
      isModalSubmit: () => action.endsWith(':form') || action === 'presence:save',
      deferReply: async () => {
        i.deferred = true
      },
      reply: async (p) => replies.push(p.content),
      editReply: async (p) => replies.push(p.content ?? p),
      showModal: async (p) => replies.push(p.toJSON()),
      update: async (p) => replies.push(p.content),
      isFromMessage: () => true,
      ...extra,
    }
    return handleFeature(db, i, action)
  }
  return { db, guild, client, log, posts, rooms, replies, channels, dms, user, presence, interaction }
}
test('guild command options, exact ticket UI and validation', () => {
  assert.deepEqual(
    guildCommands.map((x) => x.toJSON().name),
    ['ticket-ayar', 'ticket-panel', 'cekilis', 'durum'],
  )
  assert.equal(ticketPanel().embeds[0].color, 0x9fdcff)
  assert.equal(ticketPanel().components[0].toJSON().components[0].custom_id, 'jw-ticket:open:join')
  const inputs = ticketForm()
    .toJSON()
    .components.map((x) => x.components[0])
  assert.deepEqual(
    inputs.map((x) => x.max_length),
    [20, 3, 80, 300, 200],
  )
  assert.deepEqual(
    inputs.map((x) => x.style),
    [1, 1, 1, 2, 1],
  )
  assert.equal(ticketName(42, '__ÇAĞRI ŞÜÖ!'), 'katilim-0042-cagri-suo')
  assert.equal(ticketName(1, '!!!'), 'katilim-0001')
  assert.match(
    formatAnswers(() => ''),
    /Rust'ta kaç saatin var/,
  )
  const { guild } = fixture()
  assert.equal(validation(guild, { staffRoleIds: '[]' }), 'En az bir yetkili rolü girin.')
  assert.equal(validation(guild, { staffRoleIds: '["123"]' }), '15-22 haneli bir Discord ID olmalı.')
  assert.match(reason({ code: 50013 }), /Kanalları Yönet/)
  assert.equal(reason({ message: 'x'.repeat(300) }).length, 200)
})
test('ticket opening is private, modal first, concurrent submissions create one, closure archives HTML safely', async () => {
  const { db, interaction, rooms, replies, posts, log, dms, channels, client } = fixture()
  await interaction('ticket-panel')
  assert.equal(replies.at(-1), 'Önce ticket ayarlarını kaydet.')
  await interaction('ticket-ayar', { memberPermissions: { has: () => false } })
  assert.equal(db.get('SELECT count(*) n FROM ticket_settings').n, 0)
  await interaction('ticket-ayar')
  await interaction('ticket-panel')
  await interaction('jw-ticket:open:join')
  assert.equal(replies.at(-1).custom_id, 'jw-ticket:form')
  assert.equal(rooms.length, 0)
  await Promise.all([interaction('jw-ticket:form'), interaction('jw-ticket:form')])
  assert.equal(rooms.length, 1)
  assert.equal(rooms[0].options.name, 'katilim-0001-ogut')
  assert.deepEqual(rooms[0].options.permissionOverwrites[0].deny, ['ViewChannel'])
  assert.deepEqual(posts.at(-1).allowedMentions, { parse: [], users: [id(1)], roles: [id(4)] })
  assert.match(replies.at(-1), /Zaten açık/)
  const info = { channel: rooms[0], channelId: rooms[0].id, memberPermissions: { has: () => false } }
  await interaction('jw-ticket:close', { ...info, user: { id: id(66) } })
  assert.equal(replies.at(-1), "Bu ticket'ı kapatma yetkin yok.")
  await interaction('jw-ticket:close', info)
  const t = db.get('SELECT * FROM tickets')
  assert.equal(t.status, 'closed')
  assert.match(JSON.parse(t.transcript)[0].content, /Başlık/)
  assert.equal(dms.length, 1)
  const file = log[1].files[0]
  assert.equal(file.name, 'ticket-0001.html')
  assert(!file.attachment.toString().includes('<script>'))
  assert.match(file.attachment.toString(), /&lt;script&gt;/)
  db.run('UPDATE tickets SET deleteAt=1')
  cleanup(db, client)
  assert(!channels.has(info.channelId))
})
test('manual and offline channel deletion allow reopening, logs optional', async () => {
  const { db, interaction, guild, rooms, channels } = fixture()
  await interaction('ticket-ayar')
  channels.delete(id(5))
  await interaction('jw-ticket:form')
  channels.delete(rooms[0].id)
  await interaction('jw-ticket:form')
  assert.equal(db.get('SELECT closedByName FROM tickets WHERE number=1').closedByName, 'kanal silinmiş')
  deleted(db, guild.id, rooms[1].id)
  assert.equal(
    db.get('SELECT closedByName FROM tickets WHERE number=2').closedByName,
    "kanal Discord'dan silindi",
  )
})
test('transcript keeps welcome and no more than 1000 messages', async () => {
  const msg = (n) => ({
    id: String(n),
    createdTimestamp: n,
    author: { id: '2', username: 'a' },
    cleanContent: String(n),
    embeds: [],
    attachments: new Map(),
  })
  let n = 1100
  const ch = {
    messages: {
      fetch: async (o) =>
        typeof o === 'string'
          ? msg(1)
          : new Collection(Array.from({ length: 100 }, () => [String(n), msg(n--)])),
    },
  }
  const result = await transcript(ch, '1')
  assert.equal(result.length, 1000)
  assert.equal(result[0].at, 1)
  assert.equal(result.at(-1).at, 1100)
})
test('giveaway entry uniqueness, eligibility, automatic end, announcement once', async () => {
  const { db, client, user, interaction, posts } = fixture()
  await interaction('cekilis')
  const entry = () => interaction('draw:join:1', { memberPermissions: { has: () => false } })
  await Promise.all([entry(), entry()])
  assert.equal(db.get('SELECT count(*) n FROM giveaway_entries').n, 1)
  await interaction('draw:leave:1')
  await entry()
  db.run('UPDATE giveaways SET ends=1')
  for (let j = 0; j < 2; j++) {
    tickFeatures(db, client)
    await db.serial('draw:1', async () => {})
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.deepEqual(JSON.parse(db.get('SELECT winners FROM giveaways').winners), [user.id])
  assert.equal(posts.filter((p) => p.content).length, 1)
  assert.equal(sample(['1', '1', '2'], 10).length, 2)
})
test('presence owner restriction, text and restore', async () => {
  const { db, client, interaction, presence, replies } = fixture()
  await interaction('durum', { user: { id: id(67) } })
  assert.match(replies.at(-1), /bot sahibi/)
  await interaction('presence:status', { isStringSelectMenu: () => true, values: ['idle'] })
  await interaction('presence:save', { fields: { getTextInputValue: () => 'JW Rust' } })
  restorePresence(db, client)
  assert.equal(presence.at(-1).status, 'idle')
  assert.equal(presence.at(-1).activities[0].name, 'JW Rust')
})
