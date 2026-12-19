CREATE TABLE guilds(guild TEXT PRIMARY KEY, retention INTEGER NOT NULL DEFAULT 30 CHECK(retention BETWEEN 1 AND 365));
CREATE TABLE permissions(guild TEXT REFERENCES guilds, scope TEXT, role TEXT, PRIMARY KEY(guild,scope,role));
CREATE TABLE events(
 id INTEGER PRIMARY KEY, guild TEXT NOT NULL REFERENCES guilds, kind TEXT NOT NULL CHECK(kind IN ('wipe','invite')),
 owner TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft', config TEXT NOT NULL CHECK(json_valid(config)),
 start INTEGER, end INTEGER, message TEXT, board TEXT, dirty INTEGER DEFAULT 0, updated INTEGER DEFAULT 0,
 version INTEGER DEFAULT 0, created INTEGER NOT NULL
);
CREATE INDEX event_list ON events(guild,kind,state);
CREATE UNIQUE INDEX one_contest ON events(guild) WHERE kind='invite' AND state IN ('active','paused');
CREATE TABLE audience(event INTEGER REFERENCES events, user TEXT, PRIMARY KEY(event,user));
CREATE TABLE responses(event INTEGER REFERENCES events, user TEXT, status TEXT CHECK(status IN ('yes','late','no')),
 reason TEXT, eta TEXT, note TEXT, at INTEGER NOT NULL, PRIMARY KEY(event,user));
CREATE TABLE history(id INTEGER PRIMARY KEY,event INTEGER REFERENCES events,user TEXT,actor TEXT,old TEXT,status TEXT,reason TEXT,eta TEXT,note TEXT,at INTEGER NOT NULL);
CREATE INDEX history_lookup ON history(event,user,at);
CREATE TABLE jobs(event INTEGER REFERENCES events,offset INTEGER,due INTEGER,state TEXT DEFAULT 'ready',PRIMARY KEY(event,offset));
CREATE INDEX ready_jobs ON jobs(state,due);
CREATE TABLE contestants(event INTEGER REFERENCES events,user TEXT,disqualified INTEGER DEFAULT 0,blocked INTEGER DEFAULT 0,joined INTEGER,PRIMARY KEY(event,user));
CREATE TABLE links(event INTEGER,user TEXT,code TEXT UNIQUE NOT NULL,PRIMARY KEY(event,user),FOREIGN KEY(event,user) REFERENCES contestants);
CREATE TABLE snapshots(event INTEGER REFERENCES events,code TEXT,uses INTEGER,PRIMARY KEY(event,code));
CREATE TABLE records(id INTEGER PRIMARY KEY,event INTEGER REFERENCES events,user TEXT NOT NULL,owner TEXT,code TEXT,
 joined INTEGER NOT NULL,due INTEGER NOT NULL,status TEXT NOT NULL,reason TEXT,departed INTEGER,credited INTEGER,
 UNIQUE(event,user,joined),FOREIGN KEY(event,owner) REFERENCES contestants);
CREATE UNIQUE INDEX one_credit ON records(event,user) WHERE status IN ('pending','valid','review');
CREATE INDEX verification ON records(event,status,due);
CREATE INDEX by_inviter ON records(event,owner);
CREATE TABLE adjustments(id INTEGER PRIMARY KEY,event INTEGER,user TEXT,delta INTEGER,actor TEXT,reason TEXT,at INTEGER,
 FOREIGN KEY(event,user) REFERENCES contestants);
CREATE TABLE rewards(event INTEGER REFERENCES events,rank INTEGER,kind TEXT,description TEXT,role TEXT,PRIMARY KEY(event,rank));
CREATE TABLE winners(event INTEGER,rank INTEGER,user TEXT,score INTEGER,status TEXT DEFAULT 'waiting',claimed INTEGER,
 PRIMARY KEY(event,user),UNIQUE(event,rank),FOREIGN KEY(event,user) REFERENCES contestants);
CREATE TABLE audit(id INTEGER PRIMARY KEY,guild TEXT REFERENCES guilds,event INTEGER REFERENCES events,actor TEXT,action TEXT,detail TEXT,at INTEGER);
CREATE INDEX guild_logs ON audit(guild,id);
CREATE TABLE notifications(event INTEGER REFERENCES events,key TEXT,target TEXT,state TEXT,at INTEGER,error TEXT,PRIMARY KEY(event,key,target));