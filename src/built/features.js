import { ActionRowBuilder, ActivityType, ButtonBuilder, ButtonStyle, ChannelType, ModalBuilder, PermissionFlagsBits, SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, escapeMarkdown, } from 'discord.js';
import { ticket, cleanup, deleted } from './tickets.js';
import { giveaway, tickDraws } from './giveaways.js';
const admin = (name, description) => new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
const setup = admin('ticket-ayar', 'Klana katılım ticket ayarlarını kaydet')
    .addChannelOption((o) => o
    .setName('panel_kanali')
    .setDescription('Başvuru paneli')
    .addChannelTypes(ChannelType.GuildText)
    .setRequired(true))
    .addChannelOption((o) => o
    .setName('kategori')
    .setDescription('Özel başvuru kanallarının kategorisi')
    .addChannelTypes(ChannelType.GuildCategory)
    .setRequired(true));
for (let j = 1; j <= 5; j++)
    setup.addRoleOption((o) => o
        .setName('yetkili_rol_' + j)
        .setDescription('Başvuru yetkilisi ' + j)
        .setRequired(j === 1));
setup.addChannelOption((o) => o
    .setName('log_kanali')
    .setDescription('Yetkililere özel HTML kayıt kanalı')
    .addChannelTypes(ChannelType.GuildText));
export const guildCommands = [
    setup,
    admin('ticket-panel', 'Klana katılım panelini gönder'),
    admin('cekilis', 'Ödüllü çekiliş başlat')
        .addStringOption((o) => o.setName('odul').setDescription('Ödül adı').setMaxLength(100).setRequired(true))
        .addIntegerOption((o) => o
        .setName('dakika')
        .setDescription('Çekiliş süresi (dakika)')
        .setMinValue(1)
        .setMaxValue(525600)
        .setRequired(true))
        .addIntegerOption((o) => o.setName('kazanan').setDescription('Kazanan sayısı').setMinValue(1).setMaxValue(20))
        .addRoleOption((o) => o.setName('rol').setDescription('Katılım için gerekli rol'))
        .addChannelOption((o) => o.setName('kanal').setDescription('Çekiliş kanalı').addChannelTypes(ChannelType.GuildText)),
    new SlashCommandBuilder()
        .setName('durum')
        .setDescription('Botun çevrimiçi durumunu ve etkinliğini yönet'),
];
export async function syncGuild(g) {
    const current = await g.commands.fetch();
    for (const spec of guildCommands) {
        const cmd = current.find((x) => x.type === 1 && x.name === spec.name);
        const data = JSON.parse(JSON.stringify(spec.toJSON()));
        if (!cmd || !cmd.equals(data, true))
            await g.commands.create(spec);
    }
}
const statuses = { online: 'Çevrimiçi', idle: 'Boşta', dnd: 'Rahatsız etmeyin', invisible: 'Görünmez' };
const types = { 0: 'Oynuyor', 2: 'Dinliyor', 3: 'İzliyor', 5: 'Yarışıyor' };
function state(db) {
    return (db.get('SELECT * FROM bot_presence WHERE id=1') || {
        status: 'online',
        activity: ActivityType.Playing,
        label: '',
    });
}
export function restorePresence(db, client) {
    const s = state(db);
    client.user.setPresence({
        status: s.status,
        activities: s.label ? [{ type: s.activity, name: s.label }] : [],
    });
}
export function isOwner(client, id) {
    const owner = client.application.owner;
    return (id ===
        (process.env.BOT_OWNER_ID?.trim() || (owner && ('ownerId' in owner ? owner.ownerId : owner.id))));
}
function select(id, options, current) {
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId('presence:' + id)
        .addOptions(Object.entries(options).map(([value, label]) => ({ label, value, default: value === current }))));
}
async function presence(db, i, action) {
    if (!isOwner(i.client, i.user.id))
        return i.reply({
            flags: 64,
            content: 'Bot durumu tüm sunucularda ortaktır. Yalnızca bot sahibi değiştirebilir.',
        });
    const s = state(db);
    if (action === 'presence:edit' && i.isButton()) {
        const field = new TextInputBuilder()
            .setCustomId('text')
            .setLabel('Etkinlik metni')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(128)
            .setPlaceholder('JW Rust');
        if (s.label)
            field.setValue(s.label);
        return i.showModal(new ModalBuilder()
            .setCustomId('presence:save')
            .setTitle('Bot durumu')
            .addComponents(new ActionRowBuilder().addComponents(field)));
    }
    if (i.isStringSelectMenu()) {
        const v = i.values[0];
        if (action === 'presence:status' && Object.hasOwn(statuses, v))
            s.status = v;
        else if (action === 'presence:type' && Object.hasOwn(types, v))
            s.activity = Number(v);
        else
            throw Error('Geçersiz seçim');
    }
    else if (i.isModalSubmit()) {
        s.label = i.fields.getTextInputValue('text').trim();
        if (!s.label || s.label.length > 128)
            return i.reply({ flags: 64, content: '1–128 karakterlik bir metin girin.' });
    }
    else if (action === 'presence:clear')
        s.label = '';
    if (action !== 'durum' && action !== 'presence:show') {
        db.run('INSERT OR REPLACE INTO bot_presence VALUES(1,?,?,?)', s.status, s.activity, s.label);
        db.audit(i.guildId, null, i.user.id, 'Bot durumu güncellendi');
        restorePresence(db, i.client);
    }
    const payload = {
        content: `**JW Rust  /  Bot durumu**\n${statuses[s.status]}  ·  ${s.label ? types[s.activity] + '  ·  ' + escapeMarkdown(s.label) : 'Etkinlik kapalı'}\n-# Değişiklikler tüm sunucularda geçerlidir.`,
        allowedMentions: { parse: [] },
        components: [
            select('status', statuses, s.status),
            select('type', types, String(s.activity)),
            new ActionRowBuilder().addComponents(new ButtonBuilder()
                .setCustomId('presence:edit')
                .setLabel('Metni düzenle')
                .setStyle(ButtonStyle.Primary), new ButtonBuilder()
                .setCustomId('presence:clear')
                .setLabel('Etkinliği kaldır')
                .setStyle(ButtonStyle.Secondary)),
        ],
    };
    if (!i.isChatInputCommand() && (!i.isModalSubmit() || i.isFromMessage()) && action !== 'presence:show')
        return i.update(payload);
    return i.reply({ ...payload, flags: 64 });
}
export function featureAction(action) {
    return (guildCommands.some((c) => c.name === action) ||
        ['jw-ticket:', 'presence:', 'draw:'].some((x) => action?.startsWith(x)));
}
export async function handleFeature(db, i, action) {
    try {
        if (!i.guild || !i.member)
            throw Error('Sunucu bulunamadı');
        db.run('INSERT OR IGNORE INTO guilds(guild) VALUES(?)', i.guildId);
        if (action === 'durum' || action.startsWith('presence:'))
            return await presence(db, i, action);
        if (action === 'cekilis' || action.startsWith('draw:'))
            return await giveaway(db, i, action);
        return await ticket(db, i, action);
    }
    catch (err) {
        const msg = i.isModalSubmit() ? 'Form gönderilemedi, tekrar dene.' : 'Bir hata oldu, tekrar dene.';
        console.error('Etkileşim', action.split(':')[0], err.code || 'ERROR');
        if (i.deferred || i.replied)
            await i.editReply({ content: msg }).catch(() => { });
        else
            await i.reply({ flags: 64, content: msg }).catch(() => { });
    }
}
export function tickFeatures(db, client) {
    cleanup(db, client);
    tickDraws(db, client);
}
export { deleted };
