-- =====================================================================
-- J.A.R.V.I.S. — TEBHOS — Çekirdek şema (PostgreSQL 15+ / pgvector)
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------- Sunucular ve ayarlar ----------
CREATE TABLE IF NOT EXISTS servers (
  id              TEXT PRIMARY KEY,
  name            TEXT,
  owner_id        TEXT,
  locale          TEXT NOT NULL DEFAULT 'tr',
  log_channel_id  TEXT,
  alert_channel_id TEXT,              -- acil durum (raid) bildirimi
  settings        JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {log:{events:[...]}, ai:{enabled}, ...}
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Kullanıcı profili (hitap, tercihler) ----------
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id     TEXT PRIMARY KEY,
  hitap       TEXT,                    -- "Efendim", "Patron", ...
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Sunucu üyesi bağlamı (roller, takma ad) ----------
CREATE TABLE IF NOT EXISTS member_profiles (
  server_id  TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  nickname   TEXT,
  roles      TEXT[] NOT NULL DEFAULT '{}',
  joined_at  TIMESTAMPTZ,
  notes      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, user_id)
);

-- ---------- Uzun vadeli vektör hafıza (RAG) ----------
-- scope: 'user' (kişiye özel), 'server' (sunucu bilgisi), 'member' (kişi+sunucu)
CREATE TABLE IF NOT EXISTS memories (
  id          BIGSERIAL PRIMARY KEY,
  scope       TEXT NOT NULL CHECK (scope IN ('user','server','member')),
  server_id   TEXT,
  user_id     TEXT,
  kind        TEXT NOT NULL DEFAULT 'exchange',  -- exchange | fact | preference | summary
  content     TEXT NOT NULL,
  embedding   vector(768) NOT NULL,
  importance  SMALLINT NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS memories_embedding_hnsw
  ON memories USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS memories_user_idx   ON memories (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS memories_server_idx ON memories (server_id, created_at DESC);

-- ---------- Denetim kaydı (aylık bölümlenmiş) ----------
CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGSERIAL,
  server_id   TEXT NOT NULL,
  event_type  TEXT NOT NULL,     -- message_delete, member_join, role_update, ban_add, voice_move, command_use ...
  actor_id    TEXT,
  target_id   TEXT,
  channel_id  TEXT,
  data        JSONB NOT NULL DEFAULT '{}'::jsonb,
  search      TSVECTOR,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE INDEX IF NOT EXISTS audit_server_time ON audit_logs (server_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_type        ON audit_logs (server_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_target      ON audit_logs (server_id, target_id);
CREATE INDEX IF NOT EXISTS audit_search      ON audit_logs USING gin (search);

-- Ay bölümü oluşturucu (uygulama her gün çağırır; idempotent)
CREATE OR REPLACE FUNCTION ensure_audit_partition(d DATE) RETURNS void AS $$
DECLARE
  start_d DATE := date_trunc('month', d)::date;
  end_d   DATE := (date_trunc('month', d) + interval '1 month')::date;
  pname   TEXT := 'audit_logs_' || to_char(start_d, 'YYYY_MM');
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF audit_logs FOR VALUES FROM (%L) TO (%L)',
    pname, start_d, end_d);
END $$ LANGUAGE plpgsql;

SELECT ensure_audit_partition(now()::date);
SELECT ensure_audit_partition((now() + interval '1 month')::date);

-- Arama vektörü otomatik doldurma
CREATE OR REPLACE FUNCTION audit_search_fill() RETURNS trigger AS $$
BEGIN
  NEW.search := to_tsvector('simple',
    coalesce(NEW.event_type,'') || ' ' || coalesce(NEW.actor_id,'') || ' ' ||
    coalesce(NEW.target_id,'') || ' ' || coalesce(NEW.data->>'content','') || ' ' ||
    coalesce(NEW.data->>'before','') || ' ' || coalesce(NEW.data->>'after','') || ' ' ||
    coalesce(NEW.data->>'reason',''));
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_search_trg ON audit_logs;
CREATE TRIGGER audit_search_trg BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_search_fill();

-- ---------- Moderasyon vakaları ----------
CREATE TABLE IF NOT EXISTS moderation_cases (
  id           BIGSERIAL PRIMARY KEY,
  server_id    TEXT NOT NULL,
  case_no      INT  NOT NULL,
  action       TEXT NOT NULL,  -- timeout | kick | ban | unban | warn | purge | lock
  user_id      TEXT,
  moderator_id TEXT NOT NULL,
  reason       TEXT,
  duration_ms  BIGINT,
  via          TEXT NOT NULL DEFAULT 'command',  -- command | nl | antiraid | linkguard
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ,
  UNIQUE (server_id, case_no)
);

-- ---------- Güvenlik ayarları ----------
CREATE TABLE IF NOT EXISTS guard_settings (
  server_id TEXT PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
  antiraid  JSONB NOT NULL DEFAULT '{
    "enabled": true,
    "joinLimit": 8, "joinWindowSec": 10,
    "minAccountAgeDays": 3, "newAccountWeight": 2,
    "msgLimit": 6, "msgWindowSec": 5,
    "dupLimit": 4, "dupWindowSec": 15,
    "lockdownMinutes": 15, "action": "timeout"
  }'::jsonb,
  linkguard JSONB NOT NULL DEFAULT '{
    "enabled": true,
    "blockInvites": true, "blockShorteners": false,
    "resolveRedirects": true, "maxRisk": 60,
    "action": "delete_warn"
  }'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS link_whitelist (
  server_id TEXT NOT NULL,
  domain    TEXT NOT NULL,
  added_by  TEXT,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, domain)
);

CREATE TABLE IF NOT EXISTS guard_exempt_roles (
  server_id TEXT NOT NULL,
  role_id   TEXT NOT NULL,
  scope     TEXT NOT NULL DEFAULT 'all',  -- all | link | spam
  PRIMARY KEY (server_id, role_id, scope)
);

CREATE TABLE IF NOT EXISTS domain_blacklist (
  domain   TEXT PRIMARY KEY,
  source   TEXT NOT NULL,           -- feed URL veya 'manual'
  category TEXT NOT NULL DEFAULT 'phishing',
  added_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS raid_incidents (
  id         BIGSERIAL PRIMARY KEY,
  server_id  TEXT NOT NULL,
  trigger    TEXT NOT NULL,   -- join_rate | msg_spam | dup_spam | manual
  stats      JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ
);

-- ---------- Ekonomi ----------
CREATE TABLE IF NOT EXISTS wallets (
  server_id  TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  balance    BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  bank       BIGINT NOT NULL DEFAULT 0 CHECK (bank >= 0),
  last_daily TIMESTAMPTZ,
  last_work  TIMESTAMPTZ,
  PRIMARY KEY (server_id, user_id)
);
CREATE TABLE IF NOT EXISTS ledger (
  id         BIGSERIAL PRIMARY KEY,
  server_id  TEXT NOT NULL,
  from_user  TEXT,
  to_user    TEXT,
  amount     BIGINT NOT NULL,
  reason     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger (server_id, to_user, created_at DESC);

-- ---------- Oyun istatistikleri ----------
CREATE TABLE IF NOT EXISTS game_stats (
  server_id TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  engine    TEXT NOT NULL,
  played    INT NOT NULL DEFAULT 0,
  wins      INT NOT NULL DEFAULT 0,
  losses    INT NOT NULL DEFAULT 0,
  points    BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (server_id, user_id, engine)
);

-- ---------- Sunucuya özel (veri güdümlü) komutlar ----------
CREATE TABLE IF NOT EXISTS custom_commands (
  server_id  TEXT NOT NULL,
  name       TEXT NOT NULL,
  template   TEXT NOT NULL,       -- text | random | embed | http_json
  params     JSONB NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, name)
);

-- ---------- Görsel işleri ----------
CREATE TABLE IF NOT EXISTS image_jobs (
  id         TEXT PRIMARY KEY,
  server_id  TEXT,
  channel_id TEXT,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'generate',  -- generate | edit
  prompt     TEXT NOT NULL,
  provider   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'queued',    -- queued | running | done | failed
  error      TEXT,
  ms         INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
