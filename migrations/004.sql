CREATE TABLE ticket_settings (
  guildId TEXT PRIMARY KEY, panelChannelId TEXT NOT NULL, categoryId TEXT NOT NULL,
  staffRoleIds TEXT NOT NULL CHECK(json_valid(staffRoleIds) AND json_array_length(staffRoleIds) BETWEEN 1 AND 10),
  logChannelId TEXT
);
CREATE TABLE tickets (
  id INTEGER PRIMARY KEY, number INTEGER UNIQUE NOT NULL, guildId TEXT NOT NULL,
  channelId TEXT UNIQUE NOT NULL, openerId TEXT NOT NULL, openerName TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('open','closed')), createdAt INTEGER NOT NULL,
  answers TEXT NOT NULL, closedAt INTEGER, closedByName TEXT, transcript TEXT,
  deleteAt INTEGER, welcomeId TEXT
);
CREATE UNIQUE INDEX single_open_ticket ON tickets(guildId,openerId) WHERE status='open';
CREATE INDEX ticket_cleanup ON tickets(deleteAt) WHERE deleteAt IS NOT NULL;
CREATE TABLE giveaways (
  id INTEGER PRIMARY KEY, guild TEXT NOT NULL, channel TEXT NOT NULL, message TEXT,
  owner TEXT NOT NULL, prize TEXT NOT NULL, ends INTEGER NOT NULL, amount INTEGER NOT NULL,
  role TEXT, state TEXT NOT NULL DEFAULT 'active', winners TEXT NOT NULL DEFAULT '[]',
  dirty INTEGER NOT NULL DEFAULT 1, announced INTEGER NOT NULL DEFAULT 0, round INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX giveaway_due ON giveaways(state,ends);
CREATE TABLE giveaway_entries (
  giveaway INTEGER REFERENCES giveaways ON DELETE CASCADE, user TEXT, PRIMARY KEY(giveaway,user)
);
CREATE TABLE bot_presence (
  id INTEGER PRIMARY KEY CHECK(id=1), status TEXT NOT NULL, activity INTEGER NOT NULL, label TEXT NOT NULL
);
