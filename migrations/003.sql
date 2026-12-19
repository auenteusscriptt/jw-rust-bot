CREATE TABLE onboarding (
  guild TEXT PRIMARY KEY REFERENCES guilds(guild) ON DELETE CASCADE,
  roles TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(roles)),
  template TEXT,
  since INTEGER NOT NULL
);
CREATE TABLE arrivals (
  guild TEXT REFERENCES onboarding(guild) ON DELETE CASCADE,
  user TEXT NOT NULL,
  joined INTEGER NOT NULL,
  PRIMARY KEY(guild,user)
);
