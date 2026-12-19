import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
export class Notice extends Error {}
export function check(ok, msg = 'Bu işlem için yetkiniz yok.') {
  if (!ok) throw new Notice(msg)
}
export function open(path = process.env.DB_PATH || 'data/rust.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const require = createRequire(import.meta.url)
  const legacy = process.versions.node.startsWith('20.')
  let sql
  try {
    const SQLite = require(legacy ? 'better-sqlite3-node20' : 'better-sqlite3')
    sql = new SQLite(path)
  } catch (err) {
    if (legacy || !['MODULE_NOT_FOUND', 'ERR_DLOPEN_FAILED'].includes(err.code)) throw err
    const { DatabaseSync } = require('node:sqlite')
    sql = new DatabaseSync(path)
  }
  sql.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
  const db = {
    sql,
    get: (q, ...a) => sql.prepare(q).get(...a),
    all: (q, ...a) => sql.prepare(q).all(...a),
    run: (q, ...a) => sql.prepare(q).run(...a),
    tx(fn) {
      sql.exec('BEGIN IMMEDIATE')
      try {
        const r = fn()
        if (r?.then) throw Error('Async transaction')
        sql.exec('COMMIT')
        return r
      } catch (err) {
        sql.exec('ROLLBACK')
        throw err
      }
    },
    audit(g, id, u, a, d = '') {
      return db.run(
        'INSERT INTO audit(guild,event,actor,action,detail,at) VALUES(?,?,?,?,?,?)',
        g,
        id,
        u,
        a,
        d,
        Date.now(),
      ).lastInsertRowid
    },
    event(g, id) {
      const e = db.get('SELECT * FROM events WHERE guild=? AND id=?', g, id)
      if (e) e.c = JSON.parse(e.config)
      return e
    },
    save(e, u, a, d = '') {
      check(
        db.run(
          'UPDATE events SET state=?,start=?,end=?,config=?,dirty=dirty+1,version=version+1 WHERE guild=? AND id=? AND version=?',
          e.state,
          e.start,
          e.end,
          JSON.stringify(e.c),
          e.guild,
          e.id,
          e.version,
        ).changes,
        'Panel değişti. Yenileyip tekrar deneyin.',
      )
      e.version++
      db.audit(e.guild, e.id, u, a, d)
    },
    touch(id) {
      db.run('UPDATE events SET dirty=dirty+1 WHERE id=?', id)
    },
  }
  db.tx(() => {
    const v = db.get('PRAGMA user_version').user_version
    check(v <= 4, 'Veritabanı sürümü daha yeni.')
    if (!v)
      sql.exec(
        readFileSync(new URL('../migrations/001.sql', import.meta.url), 'utf8') +
          '\nPRAGMA user_version=1;',
      )
    if (v < 2)
      sql.exec(
        readFileSync(new URL('../migrations/002.sql', import.meta.url), 'utf8') +
          '\nPRAGMA user_version=2;',
      )
    if (v < 3)
      sql.exec(
        readFileSync(new URL('../migrations/003.sql', import.meta.url), 'utf8') +
          '\nPRAGMA user_version=3;',
      )
    if (v < 4)
      sql.exec(
        readFileSync(new URL('../migrations/004.sql', import.meta.url), 'utf8') +
          '\nPRAGMA user_version=4;',
      )
  })
  return db
}
if (import.meta.main) {
  open().sql.close()
  console.log('Veritabanı hazır.')
}
