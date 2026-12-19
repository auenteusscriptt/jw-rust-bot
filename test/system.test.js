import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as path } from 'node:path'
import { Collection } from 'discord.js'
import { open } from '../src/db.js'
import { create, respond, purge, stats, validate, day, min, local, parse, can } from '../src/domain.js'
import { join, leave, ranking, decide, identify, claim, finalize, verify } from '../src/contest.js'
import { sync, link, deliver, once, channel } from '../src/discord.js'
import { publish, tickContest, tickWipe, resolveBatch, serial } from '../src/scheduler.js'
import { route, dialog, handle } from '../src/interactions.js'
import { publicPanel, csv } from '../src/ui.js'

function setup(kind = 'wipe', file = ':memory:') {
  const db = open(file),
    now = Math.floor(Date.now() / min) * min
  const sent = [],
    edits = [],
    dms = [],
    codes = new Collection(),
    cache = new Collection()
  const ch = {
    guildId: '1',
    type: 0,
    permissionsFor: () => ({ has: () => true }),
    send: async (data) => {
      sent.push(data)
      return { id: String(sent.length) }
    },
    messages: { edit: async (id, data) => edits.push(data) },
    createInvite: async () => {
      const inv = { code: 'code' + sent.length + codes.size, uses: 0 }
      codes.set(inv.code, inv)
      return inv
    },
  }
  const g = {
    id: '1',
    ownerId: '10',
    available: true,
    channels: { fetch: async () => ch },
    roles: { cache: new Collection() },
    members: { cache, list: async () => cache, fetch: async ({ user }) => cache.get(user) },
    invites: { fetch: async () => codes },
  }
  function user(id, when = now - 100 * day) {
    const m = {
      guild: g,
      id,
      permissions: { has: () => false },
      roles: { cache: new Collection() },
      joinedTimestamp: when,
      user: { bot: false, id, createdTimestamp: now - 200 * day },
      send: async (data) => dms.push(data),
    }
    cache.set(id, m)
    return m
  }
  const admin = user('10'),
    player = user('11')
  g.members.me = { permissions: { has: () => true } }
  function interaction(customId, m = admin, values = [], data = {}) {
    return {
      customId,
      user: m.user,
      member: m,
      guild: g,
      guildId: g.id,
      values,
      fields: {
        getSelectedRoles: () => new Map([['42', {}]]),
        getTextInputValue: (key) => data[key] ?? '',
      },
    }
  }
  const e = create(db, g.id, admin.id, kind)
  Object.assign(e.c, {
    title: 'Test',
    server: 'Rust',
    address: 'example.org:28015',
    channel: '50',
    log: '51',
    prize: 'VIP',
    stay: 1,
  })
  if (kind === 'wipe') {
    e.c.roles = ['42']
    g.roles.cache.set('42', { id: '42' })
    for (const m of [admin, player]) m.roles.cache.set('42', {})
  }
  e.start = kind === 'wipe' ? now + day : now - min
  e.end = kind === 'wipe' ? null : now + day
  db.save(e, '10', 'Hazır')
  const send = (...args) => route(db, interaction(...args))
  return {
    db,
    now,
    g,
    e,
    ch,
    admin,
    player,
    sent,
    edits,
    dms,
    codes,
    user,
    interaction,
    send,
    live: () => db.event(g.id, e.id),
    start: () => publish(db, g, e, admin, now),
  }
}
const serialized = (x) => JSON.stringify(x)
test('fresh migration, WAL reopen, rollback and guild isolation', () => {
  const file = path(mkdtempSync(path(tmpdir(), 'jw-')), 'bot.sqlite')
  const { db, e } = setup('wipe', file)
  assert.throws(() =>
    db.tx(() => {
      db.run('DELETE FROM events')
      throw Error()
    }),
  )
  db.sql.close()
  const other = open(file)
  assert.equal(other.event('1', e.id).c.title, 'Test')
  assert.equal(other.event('2', e.id), undefined)
  assert.throws(() => other.run('INSERT INTO audience VALUES(99,?)', '1'))
  other.sql.close()
})
test('İstanbul calendar and invalid days', () => {
  assert.equal(local(parse('17.12.2026 21:00')), '17.12.2026 21:00')
  assert.throws(() => parse('31.02.2026 22:00'))
})
test('form, channel, preview, publish, edit same message, optimistic version', async () => {
  const { db, send, interaction, edits, sent, live } = setup()
  const modal = dialog(db, interaction('form:1:basic'))
  const data = { title: 'Yeni', server: 'EU', address: 'rust.example:28015', description: 'Test' }
  await send(modal.custom_id, undefined, [], data)
  await assert.rejects(send(modal.custom_id, undefined, [], data))
  await send('cfg:1:main:channel', undefined, ['50'])
  await send('preview:1')
  assert.equal(sent.length, 0)
  await send('publish:1')
  assert.equal(sent.length, 1)
  await send('cfg:1:access:changes')
  assert.equal(live().c.changes, false)
  await sync(db, interaction().guild, live())
  assert.equal(edits.length, 1)
  assert.equal(live().message, '1')
})
test('authorization checks cover commands, buttons, forms and selects', async () => {
  const { send, interaction, db, player } = setup()
  for (const name of [
    'new:wipe',
    'edit:1',
    'cfg:1:access:changes',
    'save:1:basic:1',
    'permissions',
    'export:1',
    'events:invite',
  ])
    await assert.rejects(send(name, player))
  assert.throws(() => dialog(db, interaction('form:1:basic', player)))
  db.run("INSERT INTO permissions VALUES('1','wipe','42')")
  player.roles.cache.set('42', {})
  assert(can(db, '1', player, 'wipe'))
  assert(!can(db, '2', player, 'wipe'))
  assert(!can(db, '1', player, 'excuse'))
  await send('edit:1', player)
})
test('answers, cancelled modal, private details, history, log delivery and retention', async () => {
  const { db, e, send, start, interaction, player, sent, dms, now, live } = setup()
  e.c.mode = 'both'
  e.c.goal = 500
  await start()
  await send('reply:1:yes', player)
  const form = dialog(db, interaction('reply:1:late', player))
  assert.equal(stats(db, 1).yes, 1)
  assert.match(serialized(publicPanel(db, live())), /%50/)
  await assert.rejects(send(form.custom_id, player, [], { reason: '   ', eta: '23:00' }))
  await assert.rejects(send(form.custom_id, player, [], { reason: 'İş', eta: '28:00' }))
  await send(form.custom_id, player, [], { reason: 'özel bilgi', eta: '23:00', note: 'not' })
  assert.equal(stats(db, 1).late, 1)
  assert.match(serialized(publicPanel(db, live())), /%0/)
  assert(!serialized(sent).includes('özel bilgi'))
  assert(serialized(dms).includes('özel bilgi'))
  assert(!serialized(await send('list:1:late', player)).includes('özel bilgi'))
  assert(serialized(await send('list:1:late')).includes('özel bilgi'))
  await send('answer:1:no', player, [], { reason: 'Hastayım' })
  await send('reply:1:yes', player)
  assert.equal(db.get('SELECT count(*) n FROM history').n, 4)
  assert.equal(stats(db, 1).total, 1)
  assert.equal(stats(db, 1).none, 1)
  await send('cfg:1:access:changes')
  await assert.rejects(send('reply:1:yes', player))
  purge(db, now + 31 * day)
  assert.equal(db.get('SELECT count(reason) n FROM history').n, 0)
})
test('scheduled reminders survive restart and lock at start without duplicates', async () => {
  const file = path(mkdtempSync(path(tmpdir(), 'jw-')), 'bot.sqlite')
  const { db, e, g, start, sent } = setup('wipe', file)
  e.c.offsets = ['60', '0']
  await start()
  db.sql.close()
  const other = open(file)
  for (const delta of [60, 60, 0, 0])
    await tickWipe(other, g, other.event('1', 1), e.start - delta * min)
  assert.equal(sent.length, 3)
  assert.equal(other.event('1', 1).state, 'locked')
  other.sql.close()
})
test('missing channels, deleted posts, delivery errors and 429 retry', async () => {
  const { g, ch, db, live, start } = setup()
  await start()
  ch.messages.edit = async () => {
    throw { code: 10008 }
  }
  await sync(db, g, live())
  assert.equal(live().message, '2')
  db.touch(1)
  ch.messages.edit = async () => {
    throw { status: 429 }
  }
  await assert.rejects(sync(db, g, live()))
  assert(live().dirty)
  ch.messages.edit = async () => {}
  await sync(db, g, live())
  assert(!live().dirty)
  g.channels.fetch = async () => null
  await assert.rejects(channel(g, '50'))
  await once(db, live(), 'dm', '11', async () => {
    throw { code: 50007 }
  })
  assert.equal(db.get('SELECT state FROM notifications').state, 'failed')
})
test('planned activation, overlap, personal link reuse and replacement', async () => {
  const { db, g, e, live, start, now, player, codes } = setup('invite')
  e.start = now + min
  await start()
  assert.equal(live().state, 'scheduled')
  await tickContest(db, g, live(), e.start)
  assert.equal(live().state, 'active')
  const copy = create(db, '1', '10', 'invite', live())
  copy.start = now
  copy.end = now + day
  assert.throws(() => validate(db, copy, now))
  const ready = live()
  ready.start = now - min
  const code = await link(db, g, ready, player)
  assert.equal(await link(db, g, ready, player), code)
  codes.clear()
  assert(await link(db, g, ready, player))
  assert.equal(db.get('SELECT count(*) n FROM links').n, 1)
})
test('ambiguous increments, deleted code, vanity and simultaneous joins', async () => {
  const before = new Map([
    ['a', 1],
    ['b', 0],
    [':vanity', 1],
  ])
  for (const change of [
    (m) => m.delete('a'),
    (m) => m.set(':vanity', 2),
    (m) => m.set('b', 2),
    (m) => m.set('a', 2).set('b', 1),
  ]) {
    const after = new Map(before)
    change(after)
    assert.equal(identify(before, after, 1), null)
  }
  const { db, g, live, start, user, now, player, codes } = setup('invite')
  await start()
  const e = live(),
    code = await link(db, g, e, player)
  for (const id of ['31', '32']) join(db, e, user(id, now), now)
  codes.get(code).uses++
  await resolveBatch(db, g, e, true)
  assert.equal(db.get("SELECT count(*) n FROM records WHERE status='unknown' AND owner IS NULL").n, 2)
  assert.equal(ranking(db, e)[0].score, 0)
})
test('pending verification, departure, repeats, bots, age, old members and self-invite', async () => {
  const { db, g, start, live, user, now, player, codes } = setup('invite')
  await start()
  const e = live(),
    code = await link(db, g, e, player)
  async function add(m) {
    join(db, e, m, m.joinedTimestamp)
    codes.get(code).uses++
    await resolveBatch(db, g, e, true)
  }
  await add(user('30', now))
  assert.equal(ranking(db, e)[0].pending, 1)
  await tickContest(db, g, e, now + min)
  assert.equal(ranking(db, e)[0].valid, 1)
  leave(db, e, '30', now + 2 * min)
  assert.equal(ranking(db, e)[0].valid, 0)
  await add(user('30', now + 3 * min))
  const bot = user('31', now + 4 * min)
  bot.user.bot = true
  await add(bot)
  const young = user('32', now + 5 * min)
  young.user.createdTimestamp = now
  await add(young)
  await add(user('10', now + 6 * min))
  await add(user('11', now + 7 * min))
  assert.equal(ranking(db, e)[0].invalid, 5)
})
test('review requires reason, manual points, tie rules, approval, winner DM, claim and replay', async () => {
  const { db, g, start, live, now, dms, send } = setup('invite')
  await start()
  let e = live()
  assert.throws(() => decide(db, e, '10', 'points', '11', ' ', 4))
  decide(db, e, '10', 'points', '11', 'test', 4, now)
  decide(db, e, '10', 'points', '10', 'test', 4, now + 1)
  assert.equal(ranking(db, e)[0].user, '11')
  await tickContest(db, g, live(), e.end)
  assert.equal(live().state, 'approval')
  finalize(db, live(), '10')
  const ready = live()
  await deliver(db, g, ready)
  assert.equal(dms.length, 1)
  await deliver(db, g, live())
  assert.equal(dms.length, 1)
  claim(db, e, '11')
  assert.throws(() => claim(db, e, '11'))
  assert.throws(() => claim(db, e, '10'))
  await send('delivery:1:11', undefined, ['sent'])
  await assert.rejects(send('delivery:1:11', undefined, ['sent']))
})
test('point cutoff and minimum stay policies', async () => {
  const { db, g, start, live, now, player, codes, user } = setup('invite')
  await start()
  const e = live(),
    code = await link(db, g, e, player)
  join(db, e, user('33', now), now)
  codes.get(code).uses++
  await resolveBatch(db, g, e, true)
  const r = db.get('SELECT * FROM records')
  e.end = now + 100
  e.c.wait = true
  verify(db, e, r, true, e.end)
  assert.equal(ranking(db, e)[0].pending, 1)
  e.c.wait = false
  verify(db, e, r, true, e.end)
  assert.equal(ranking(db, e)[0].invalid, 1)
})
test('CSV protects against spreadsheet formulas', () => {
  assert.match(csv('t', [['=SUM(1)', 'a"b']]).files[0].attachment.toString(), /'=SUM/)
})
test('component limits and unique IDs across management surfaces', async () => {
  for (const kind of ['wipe', 'invite']) {
    const { send } = setup(kind)
    for (const name of [
      'home',
      'audit',
      'permissions',
      'summary',
      'events:' + kind,
      'manage:1',
      'edit:1',
      'preview:1',
      ...(kind === 'wipe'
        ? ['tab:1:access', 'tab:1:notify', 'tab:1:log', 'list:1', 'trail:1']
        : [
            'tab:1:channels',
            'tab:1:security',
            'rewards:1',
            'people:1',
            'rank:1',
            'records:1',
            'rules:1',
            'mine:1',
          ]),
    ]) {
      const payload = await send(name),
        keys = new Set()
      let n = 0
      function walk(c) {
        n++
        if (c.custom_id) {
          assert(!keys.has(c.custom_id), name + ' ' + c.custom_id)
          keys.add(c.custom_id)
          assert(c.custom_id.length <= 100)
        }
        if (c.type === 1) assert(c.components.length >= 1 && c.components.length <= 5)
        c.components?.forEach(walk)
      }
      payload.components.forEach(walk)
      assert(n <= 40, name)
    }
  }
})
test('ephemeral interactions defer before processing and serial execution recovers', async () => {
  const { db, interaction } = setup(),
    i = interaction('home')
  const calls = []
  i.isChatInputCommand = () => true
  i.deferReply = async (p) => calls.push(p.flags)
  i.editReply = async (p) => calls.push(p.flags)
  await handle(db, i, serial())
  assert.deepEqual(calls, [64, 32768])
  const run = serial()
  await assert.rejects(
    run('1', async () => {
      throw Error()
    }),
  )
  assert.equal(await run('1', async () => 42), 42)
})

test('role delivery runs once even if a DM fails, log and result stay available', async () => {
  const { db, g, live, start, dms, player, now, sent } = setup('invite')
  db.run("INSERT INTO rewards VALUES(1,1,'role','VIP','99')")
  g.roles.cache.set('99', {
    id: '99',
    editable: true,
    managed: false,
    permissions: { any: () => false },
  })
  let adds = 0
  player.roles.add = async () => adds++
  player.send = async () => {
    throw { code: 50007 }
  }
  await start()
  decide(db, live(), '10', 'points', '11', 'Düzeltme', 3, now)
  const e = live()
  e.c.approval = false
  await tickContest(db, g, e, e.end)
  assert.equal(live().state, 'archived')
  await deliver(db, g, live())
  assert.equal(adds, 1)
  assert.equal(dms.length, 0)
  assert.equal(db.get('SELECT status FROM winners').status, 'sent')
  assert.equal(db.get("SELECT state FROM notifications WHERE key='winner'").state, 'failed')
  assert.match(serialized(sent), /ulaşılamadı/)
})
test('burst review, blacklist, disqualification and audit reason', async () => {
  const { db, g, live, start, e, player, codes, user, now } = setup('invite')
  e.c.burst = 1
  await start()
  const code = await link(db, g, live(), player)
  join(db, live(), user('30', now), now)
  codes.get(code).uses++
  await resolveBatch(db, g, live(), true)
  assert.equal(ranking(db, live())[0].review, 1)
  await assert.rejects(Promise.resolve().then(() => decide(db, live(), '10', 'accept', '1', '  ')))
  decide(db, live(), '10', 'accept', '1', 'İncelendi')
  await tickContest(db, g, live(), now + min)
  assert.equal(ranking(db, live())[0].valid, 1)
  decide(db, live(), '10', 'dq', '11', 'İhlal')
  assert.equal(ranking(db, live()).length, 0)
  decide(db, live(), '10', 'restore', '11', 'İtiraz')
  decide(db, live(), '10', 'block', '30', 'İhlal')
  assert.equal(ranking(db, live())[0].valid, 0)
  assert.match(db.get('SELECT detail FROM audit ORDER BY id DESC').detail, /İhlal/)
})
test('paused contest, early leave and post-verification leave setting', async () => {
  const { db, g, e, live, start, send, now, user, player, codes } = setup('invite')
  e.c.remove = false
  await start()
  await send('confirm:1:pause::' + live().version)
  assert.equal(live().state, 'paused')
  join(db, live(), user('31', now), now)
  assert.equal(db.get('SELECT count(*) n FROM records').n, 0)
  await send('confirm:1:resume::' + live().version)
  const code = await link(db, g, live(), player)
  for (const id of ['32', '33']) {
    join(db, live(), user(id, now), now)
    codes.get(code).uses++
    await resolveBatch(db, g, live(), true)
    leave(db, live(), id, id === '32' ? now + 1 : now + min + 1)
  }
  assert.equal(ranking(db, live())[0].valid, 1)
})
test('offline increments and unprocessed gateway events never receive credit', async () => {
  const { recover } = await import('../src/scheduler.js')
  const { db, g, live, start, user, now, codes, player } = setup('invite')
  await start()
  const code = await link(db, g, live(), player)
  join(db, live(), user('40', now), now)
  codes.get(code).uses++
  await recover(db, g)
  assert.equal(db.get('SELECT status FROM records').status, 'unknown')
  assert.equal(db.get('SELECT uses FROM snapshots WHERE code=?', code).uses, 1)
})
test('cancelled drafts are never posted and stale confirmation cannot run twice', async () => {
  const { db, g, send, live, sent } = setup()
  const { worker } = await import('../src/scheduler.js')
  const run = serial(),
    poll = worker(db, { guilds: { cache: new Map([['1', g]]) } }, run)
  const action = 'confirm:1:cancel::' + live().version
  await send(action)
  await assert.rejects(send(action))
  poll()
  await run('1', async () => true)
  assert.equal(sent.length, 0)
  assert.equal(live().dirty, 0)
})
test('discord.js serializes raw V2 components, mention whitelist and modal labels', async () => {
  const { Client, MessagePayload } = await import('discord.js')
  const { interaction, send, db } = setup()
  const c = new Client({ intents: [] })
  const msg = new MessagePayload({ client: c }, await send('edit:1')).resolveBody().body
  assert.equal(msg.components[0].type, 17)
  assert.equal(msg.flags, 32768)
  assert.deepEqual(msg.allowed_mentions.parse, [])
  assert.equal(dialog(db, interaction('form:1:date')).components[0].type, 18)
  await c.destroy()
})
test('flexible dates and times reject malformed input', () => {
  for (const s of ['20.12.2026 18.00', '20/12/2026 18:00', '20-12-2026, 18-00', '20.12.2026 18,00']) {
    assert.equal(local(parse(s)), '20.12.2026 18:00')
  }
  for (const s of ['31/02/2026 18:00', '20.12.2026 24.00', '20.12.2026 18.70'])
    assert.throws(() => parse(s))
})

test('role picker and reminders exclude bots, unrelated members, former role holders and every answer', async () => {
  const { db, g, e, start, user, admin, player, sent, interaction, live } = setup()
  const form = dialog(db, interaction('form:1:basic'))
  assert.equal(form.components.length, 5)
  assert.equal(form.components[3].component.type, 6)
  assert(!serialized(form).includes('goal'))
  assert(!serialized(dialog(db, interaction('form:1:date'))).includes('İstanbul'))
  const other = user('90')
  const bot = user('91')
  bot.user.bot = true
  bot.roles.cache.set('42', {})
  const former = user('92')
  former.roles.cache.set('42', {})
  const late = user('93')
  late.roles.cache.set('42', {})
  const no = user('94')
  no.roles.cache.set('42', {})
  await start()
  assert.equal(stats(db, 1).goal, 5)
  assert.throws(() => respond(db, e, other.id, other.id, 'yes'))
  respond(db, e, player.id, player.id, 'yes')
  respond(db, e, no.id, no.id, 'no', { reason: 'İş' })
  respond(db, e, late.id, late.id, 'late', { reason: 'İş', eta: '22.00' })
  former.roles.cache.clear()
  await tickWipe(db, g, live(), e.start - 60 * min)
  assert.deepEqual(sent.at(-1).allowedMentions.users, [admin.id])
  assert.equal(stats(db, 1).confirmed, 1)
})

test('separate file dialog, durable attachment, duplicate event and invalid upload', async () => {
  const { readUploads } = await import('../src/artwork.js')
  const { persist } = await import('../src/editor.js')
  const file = path(mkdtempSync(path(tmpdir(), 'jw-')), 'upload.sqlite')
  const { db, g, e, interaction, admin, player } = setup('wipe', file)
  assert.throws(() => dialog(db, interaction('form:1:upload', player)))
  assert.equal(dialog(db, interaction('form:1:upload')).components[0].component.type, 19)
  const data = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  )
  const fields = {
    getUploadedFiles: (key) =>
      key === 'logo'
        ? new Collection([
            ['1', { url: 'https://cdn.discordapp.com/attachments/10/15/test.png', size: data.length }],
          ])
        : null,
  }
  await assert.rejects(readUploads(e, fields, async () => new Response('bad')))
  await readUploads(e, fields, async () => new Response(data))
  await persist(db, g, e, admin, 'upload')
  db.sql.close()
  const reopened = open(file)
  const original = reopened.event('1', 1)
  const copy = create(reopened, '1', '10', 'wipe', original)
  for (const event of [original, copy]) {
    const preview = publicPanel(reopened, event, true)
    assert.equal(preview.files[0].name, 'logo.png')
    assert.deepEqual(preview.files[0].attachment, data)
    assert.match(serialized(preview.components), /attachment:\/\/logo.png/)
  }
  reopened.sql.close()
})

test('onboarding commands, per-guild settings, templates, screening and duplicate joins', async () => {
  const { welcome, nickname } = await import('../src/onboarding.js')
  const { db, g, admin, player, send, interaction } = setup()
  const names = [],
    roles = []
  g.roles.cache.set('45', { editable: true, permissions: { any: () => false } })
  for (const name of ['otorol', 'otoisim']) {
    const i = { ...interaction(''), commandName: name }
    assert.equal((await route(db, i)).flags, 32768)
    await assert.rejects(route(db, { ...i, user: player.user, member: player }))
  }
  await assert.rejects(send('auto:select', player, ['45']))
  await send('auto:select', admin, ['45'])
  await send('auto:save', admin, [], { template: 'JW | {isim}' })
  assert.throws(() => dialog(db, interaction('auto:form', player)))
  assert.equal(dialog(db, interaction('auto:form')).components[0].component.value, 'JW | {isim}')
  player.user.username = 'arda'
  player.user.globalName = 'Arda'
  assert.equal(nickname('{kullanici} {id}', player.user), 'arda 11')
  assert.equal(nickname('X'.repeat(40), player.user).length, 32)
  player.manageable = true
  player.setNickname = async (name) => names.push(name)
  player.roles.add = async (id) => roles.push(id)
  await welcome(db, player)
  player.joinedTimestamp = Date.now() + 100
  await welcome(db, { ...player, guild: { ...g, id: '2' } })
  await welcome(db, { ...player, pending: true })
  await welcome(db, { ...player, user: { ...player.user, bot: true } })
  assert.equal(names.length, 0)
  await Promise.all([welcome(db, player), welcome(db, player)])
  assert.deepEqual(names, ['JW | Arda'])
  assert.deepEqual(roles, ['45'])
  await send('auto:clearRoles')
  await send('auto:clearName')
  player.joinedTimestamp++
  await welcome(db, player)
  assert.equal(names.length, 1)
  assert.equal(roles.length, 1)
})
test('onboarding rejects dangerous roles and handles nickname failure independently', async () => {
  const { welcome } = await import('../src/onboarding.js')
  const { db, g, admin, player, send } = setup()
  const role = { editable: true, permissions: { any: () => true } }
  g.roles.cache.set('45', role)
  await assert.rejects(send('auto:select', admin, ['45']))
  role.permissions.any = () => false
  await send('auto:select', admin, ['45'])
  await assert.rejects(send('auto:save', admin, [], { template: '{invalid}' }))
  await send('auto:save', admin, [], { template: 'Yeni Üye' })
  player.joinedTimestamp = Date.now() + 100
  player.manageable = false
  let assigned = 0
  player.roles.add = async () => assigned++
  await welcome(db, player)
  assert.equal(assigned, 1)
  assert(db.get("SELECT 1 FROM audit WHERE action='Takma ad uygulanamadı'"))
  player.joinedTimestamp++
  role.permissions.any = () => true
  await welcome(db, player)
  assert.equal(assigned, 1)
})
