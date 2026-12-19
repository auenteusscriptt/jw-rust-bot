import test from 'node:test'
import assert from 'node:assert/strict'
import { syncCommands } from '../src/commands.js'

for (const guildId of [undefined, '123']) {
  test(
    'slash sync preserves unrelated commands and skips unchanged entries ' + (guildId || 'global'),
    async () => {
      const entries = new Map([['other', { name: 'other', type: 1 }]])
      const manager = {
        async fetch(options) {
          assert.equal(options.guildId, guildId)
          return new Map(entries)
        },
        async create(data, target) {
          assert.equal(target, guildId)
          entries.set(data.name, data)
        },
      }
      assert.equal(await syncCommands(manager, guildId), 6)
      assert(entries.has('otorol') && entries.has('otoisim'))
      assert.equal(await syncCommands(manager, guildId), 0)
      entries.delete('panel')
      assert.equal(await syncCommands(manager, guildId), 1)
      assert.equal(entries.size, 7)
    },
  )
}

test('does not announce success if Discord returns no registered commands', async () => {
  await assert.rejects(syncCommands({ fetch: async () => new Map(), create: async () => null }), {
    code: 'VERIFY_FAILED',
  })
})
