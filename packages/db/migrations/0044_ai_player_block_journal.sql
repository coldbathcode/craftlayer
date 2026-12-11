-- Master plan G5, owner decision 11: every block an AI player changes is journaled
-- (where, what was there, what it became, which task), so the owner can review and
-- repair what it did. The worker host writes it; adults with ai_player:manage read
-- it. The runtime role may only add and read rows: nothing edits or prunes the
-- journal. Rows go with the player when an adult removes the player.
CREATE TABLE ai_player_block_changes(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 id uuid NOT NULL,organization_id uuid NOT NULL,player_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('dig','place')),
 x integer NOT NULL CHECK(x BETWEEN -30000000 AND 30000000),
 y integer NOT NULL CHECK(y BETWEEN -4096 AND 4096),
 z integer NOT NULL CHECK(z BETWEEN -30000000 AND 30000000),
 dimension varchar(64) NOT NULL CHECK(dimension ~ '^[a-z0-9_:.-]{1,64}$'),
 before_block varchar(64) NOT NULL CHECK(before_block ~ '^[a-z0-9_:.-]{1,64}$'),
 after_block varchar(64) NOT NULL CHECK(after_block ~ '^[a-z0-9_:.-]{1,64}$'),
 task varchar(200) NOT NULL CHECK(length(trim(task))>0),
 -- When the worker saw it (its clock) and when CraftLayer stored it.
 observed_at timestamptz NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,player_id) REFERENCES ai_players(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX ai_player_block_changes_player ON ai_player_block_changes(organization_id,player_id,seq DESC);
ALTER TABLE ai_player_block_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_player_block_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON ai_player_block_changes USING(organization_id=(SELECT nullif(current_setting('app.organization_id',true),'')::uuid)) WITH CHECK(organization_id=(SELECT nullif(current_setting('app.organization_id',true),'')::uuid));
GRANT SELECT,INSERT ON ai_player_block_changes TO craftlayer_runtime;
