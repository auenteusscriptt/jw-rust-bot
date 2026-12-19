import { min, validate, audience, schedule, purge } from './domain.js'
import { identify, snapshot, attribute, verify, leave, finalize, eligible } from './contest.js'
import {
  counts,
  roster,
  sync,
  member,
  remind,
  deliver,
  channels,
  wipeLog,
  logChannel,
  code,
  friendly,
} from './discord.js'
import { check } from './db.js'
export function serial() {
  const queues = new Map()
  return function run(id, fn) {
    const previous = queues.get(id) || Promise.resolve()
    const task = previous
      .catch(() => {})
      .then(fn)
      .finally(() => {
        if (queues.get(id) === task) queues.delete(id)
      })
    queues.set(id, task)
    return task
  }
}
export async function publish(db, g, e, m, now = Date.now()) {
  check(e.state === 'draft', 'Etkinlik zaten yayımlandı.')
  validate(db, e, now)
  await channels(g, e, m)
  const ids = await roster(g, e.kind === 'wipe' ? e.c.roles : [])
  if (e.kind === 'wipe') {
    check(ids.length, 'Katılım rolünde oyuncu bulunamadı.')
    e.c.memberCount = ids.length
  }
  const data = e.kind === 'invite' ? await counts(g) : null
  db.tx(() => {
    validate(db, e, now)
    audience(db, e, ids)
    if (data) snapshot(db, e, data)
    else schedule(db, e, now)
    e.state = data && e.start > now ? 'scheduled' : 'active'
    db.save(e, m.id, 'Etkinlik yayımlandı')
  })
  await sync(db, g, db.event(g.id, e.id), true, now)
}
export async function resolveBatch(db, g, e, force = false, now = Date.now()) {
  const queued = () =>
    db.all("SELECT * FROM records WHERE event=? AND status='queued' ORDER BY id", e.id)
  let batch = queued()
  if (!batch.length || (!force && now - batch.at(-1).joined < 2500 && now - batch[0].joined < 10000))
    return
  let after = null
  try {
    after = await counts(g)
  } catch (err) {
    db.audit(g.id, e.id, 'bot', 'Sayaç okunamadı', code(err))
  }
  batch = queued()
  const before = new Map(
    db.all('SELECT * FROM snapshots WHERE event=?', e.id).map((r) => [r.code, r.uses]),
  )
  const used = before.has(':baseline') ? identify(before, after, batch.length) : null
  const owner = used && db.get('SELECT user FROM links WHERE event=? AND code=?', e.id, used)?.user
  const allowed = owner && eligible(e, await member(g, owner, true))
  attribute(db, e, batch, after, used, owner, allowed)
  const review = db.get("SELECT count(*) n FROM records WHERE event=? AND status='review'", e.id).n
  if (review)
    await logChannel(
      db,
      g,
      e,
      'review' + batch.at(-1).id,
      '🛡️ İnceleme bekliyor',
      `${review} kayıt için /panel üzerinden karar verin. Şüphe tek başına ihlal kanıtı değildir.`,
    )
}
// Gateway gaps invalidate attribution. Keep known records and take a fresh baseline.
export async function recover(db, g) {
  for (const { id } of db.all(
    "SELECT id FROM events WHERE guild=? AND kind='invite' AND state IN ('active','paused','settling')",
    g.id,
  )) {
    const e = db.event(g.id, id)
    const reset = (data) =>
      db.tx(() => {
        db.run(
          "UPDATE records SET status='unknown',reason='Bağlantı kesintisi' WHERE event=? AND status='queued'",
          id,
        )
        snapshot(db, e, data)
        db.touch(id)
      })
    reset([])
    if (e.state !== 'active') continue
    try {
      reset(await counts(g))
    } catch (err) {
      db.audit(g.id, id, 'bot', 'Sayaç yenilenemedi', friendly(err))
    }
  }
}
export async function activate(db, g, e, actor, now) {
  const ids = await roster(g),
    data = await counts(g)
  db.tx(() => {
    if (now < e.start) e.start = now
    validate(db, e, now)
    audience(db, e, ids, false)
    snapshot(db, e, data)
    e.state = 'active'
    db.save(e, actor, 'Yarışma başladı')
  })
}
export async function tickContest(db, g, e, now) {
  if (e.state === 'scheduled' && now >= e.start && now < e.end) await activate(db, g, e, 'bot', now)
  if (['active', 'paused', 'scheduled'].includes(e.state) && now >= e.end) {
    e.state = 'settling'
    db.save(e, 'bot', 'Puan kazanımı kapandı')
  }
  if (['active', 'paused', 'settling'].includes(e.state)) {
    await resolveBatch(db, g, e, e.state === 'settling', now)
    for (const r of db.all(
      `SELECT * FROM records WHERE event=? AND status='pending' AND (due<=? OR ?) ORDER BY due LIMIT 50`,
      e.id,
      now,
      Number(now >= e.end && !e.c.wait),
    )) {
      const m = r.due <= now && !r.departed ? await member(g, r.user, true) : null
      verify(db, e, r, !!m && Math.abs(m.joinedTimestamp - r.joined) < 1000, now)
    }
  }
  if (e.state === 'settling') {
    if (db.get("SELECT 1 FROM records WHERE event=? AND status IN ('pending','queued','review')", e.id))
      return
    const valid = db.all(
      "SELECT * FROM records WHERE event=? AND status='valid' AND departed IS NULL",
      e.id,
    )
    if (valid.length) {
      const members = await roster(g)
      const current = new Set(members)
      for (const r of valid)
        if (
          !current.has(r.user) ||
          Math.abs(g.members.cache.get(r.user)?.joinedTimestamp - r.joined) >= 1000
        )
          leave(db, e, r.user, now)
    }
    if (e.c.approval) {
      e.state = 'approval'
      db.save(e, 'bot', 'Kazanan onayı bekleniyor')
      await logChannel(
        db,
        g,
        e,
        'approval' + e.version,
        '🏆 Sonuçlar hazır',
        `Yarışma #${e.id} için /panel → Ödül Yönetimi üzerinden kazananları kontrol edin.`,
      )
    } else finalize(db, e, 'bot')
  }
  if (e.state === 'completed') await deliver(db, g, e)
}
export async function tickWipe(db, g, e, now) {
  if (e.state === 'active' && now >= (e.end || e.start)) {
    e.state = 'locked'
    db.save(e, 'bot', 'Yanıt süresi doldu')
    await wipeLog(db, g, e, 'close', 'auto' + e.version, 'bot')
  }
  if (!['active', 'locked'].includes(e.state)) return
  for (const job of db.all(
    `SELECT * FROM jobs WHERE event=? AND state IN ('ready','running') AND due<=? ORDER BY due`,
    e.id,
    now,
  )) {
    if (
      (e.c.target === 'none' &&
        ((e.end && now >= e.end) || (e.state === 'locked' && job.offset !== 0))) ||
      now > e.start + 10 * min ||
      (job.offset > 0 && now >= e.start)
    ) {
      db.run("UPDATE jobs SET state='expired' WHERE event=? AND offset=?", e.id, job.offset)
      continue
    }
    db.run("UPDATE jobs SET state='running' WHERE event=? AND offset=?", e.id, job.offset)
    await remind(db, g, e, 'reminder' + job.offset)
    db.run("UPDATE jobs SET state='done' WHERE event=? AND offset=?", e.id, job.offset)
  }
}
export function worker(db, client, run) {
  const busy = new Set(),
    retry = new Map()
  let lastPurge = 0
  return function poll(now = Date.now()) {
    if (now - lastPurge >= 3600000) {
      purge(db, now)
      lastPurge = now
    }
    for (const { id, guild } of db.all(
      `SELECT id,guild FROM events WHERE state NOT IN ('draft','deleted') AND (dirty>0 OR state IN ('active','scheduled','paused','settling','locked') OR (state='completed' AND kind='invite')) ORDER BY end`,
    )) {
      const g = client.guilds.cache.get(guild)
      if (!g?.available || busy.has(id) || retry.get(id) > now) continue
      busy.add(id)
      run(guild, async () => {
        const e = db.event(guild, id)
        if (!e || ['draft', 'deleted'].includes(e.state)) return
        if (e.c.unpublished) {
          db.run('UPDATE events SET dirty=0 WHERE id=?', id)
          return
        }
        const initial = e.state
        if (e.kind === 'wipe') await tickWipe(db, g, e, now)
        else await tickContest(db, g, e, now)
        const live = db.event(guild, id)
        if (
          live.dirty &&
          (now - live.updated >= (live.kind === 'wipe' ? 2000 : live.c.interval * 1000) ||
            initial !== live.state ||
            !live.message ||
            ['archived', 'approval', 'completed', 'cancelled'].includes(live.state))
        )
          await sync(db, g, live, false, now)
        retry.delete(id)
      })
        .catch((err) => {
          retry.set(id, Date.now() + 30000)
          db.audit(guild, id, 'bot', 'Zamanlayıcı uyarısı', friendly(err))
        })
        .catch((err) => console.error('SQLite', code(err)))
        .finally(() => busy.delete(id))
    }
  }
}
