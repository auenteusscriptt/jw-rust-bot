const commands = {
  otorol: 'Yeni üyelere otomatik verilecek rolleri ayarla',
  otoisim: 'Yeni üyelerin sunucudaki takma adını ayarla',
  panel: 'Rust yönetim merkezini aç',
  wipereact: 'Wipe React taslağı oluştur',
  wipegecmis: 'Wipe geçmişini ve beyanları incele',
  inviteevent: 'Davet yarışması taslağı oluştur',
}
export const commandCount = Object.keys(commands).length

export async function syncCommands(manager, guildId) {
  const fetchCommands = () => manager.fetch({ guildId, cache: false })
  const matches = (list, name, description) =>
    [...list.values()].some(
      (cmd) =>
        cmd.type === 1 &&
        cmd.name === name &&
        cmd.description === description &&
        !cmd.options?.length &&
        !cmd.defaultMemberPermissions &&
        (guildId || (cmd.contexts?.length === 1 && cmd.contexts[0] === 0)),
    )
  const current = await fetchCommands()
  let changed = 0
  for (const [name, description] of Object.entries(commands)) {
    if (matches(current, name, description)) continue
    await manager.create(
      {
        type: 1,
        name,
        description,
        defaultMemberPermissions: null,
        ...(guildId ? {} : { contexts: [0] }),
      },
      guildId,
    )
    changed++
  }
  const verified = changed ? await fetchCommands() : current
  if (!Object.entries(commands).every(([name, desc]) => matches(verified, name, desc))) {
    throw Object.assign(new Error('Komut doğrulaması başarısız'), { code: 'VERIFY_FAILED' })
  }
  return changed
}
