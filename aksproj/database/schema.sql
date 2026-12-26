-- AKS FREE CALLER — Production Relational Database Schema (PostgreSQL)
-- Notes: Replace UUID/TIMESTAMPTZ with TEXT for SQLite deployments.

CREATE TABLE users (
  id              TEXT PRIMARY KEY,
  username        VARCHAR(40) UNIQUE NOT NULL,
  display_name    VARCHAR(120) NOT NULL,
  role            VARCHAR(16) NOT NULL CHECK (role IN ('admin', 'operator')),
  password_hash   TEXT NOT NULL, -- scrypt salt:derived_hex
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE devices (
  id                           TEXT PRIMARY KEY,
  name                         VARCHAR(80) NOT NULL,
  model                        VARCHAR(80) NOT NULL DEFAULT 'Infinix Hot 8',
  android_version              VARCHAR(40) NOT NULL DEFAULT '9 (API 28)',
  token_hash                   CHAR(64) UNIQUE NOT NULL, -- SHA-256 of aks_dev_...
  token_preview                VARCHAR(32) NOT NULL,
  is_online                    BOOLEAN NOT NULL DEFAULT FALSE,
  last_heartbeat_at            TIMESTAMPTZ NULL,
  network_transport            VARCHAR(16) NOT NULL DEFAULT 'unknown'
                               CHECK (network_transport IN ('wifi', 'mobile', 'offline', 'unknown')),
  battery_level                SMALLINT NULL CHECK (battery_level BETWEEN 0 AND 100),
  is_charging                  BOOLEAN NULL,
  app_version                  VARCHAR(40) NULL,
  battery_optimization_ignored BOOLEAN NULL,
  perm_read_phone_state        BOOLEAN NULL,
  perm_call_phone              BOOLEAN NULL,
  perm_notifications           BOOLEAN NULL,
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE device_sims (
  device_id               TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  slot                    VARCHAR(8) NOT NULL CHECK (slot IN ('SIM1', 'SIM2')),
  slot_index              SMALLINT NOT NULL CHECK (slot_index IN (0, 1)),
  is_present              BOOLEAN NOT NULL DEFAULT FALSE,
  subscription_id         INTEGER NULL,
  phone_account_handle_id TEXT NULL,
  operator_name           VARCHAR(120) NULL,
  network_available       BOOLEAN NULL,
  network_type            VARCHAR(40) NULL,
  signal_level            SMALLINT NULL CHECK (signal_level BETWEEN 0 AND 4),
  signal_dbm              INTEGER NULL,
  is_default_voice        BOOLEAN NOT NULL DEFAULT FALSE,
  device_note             TEXT NULL,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (device_id, slot)
);

CREATE TABLE customers (
  id                TEXT PRIMARY KEY,
  name              VARCHAR(120) NOT NULL,
  phone             VARCHAR(40) NOT NULL,
  company           VARCHAR(120) NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',
  preferred_sim     VARCHAR(16) NOT NULL DEFAULT 'DEFAULT'
                    CHECK (preferred_sim IN ('DEFAULT', 'SIM1', 'SIM2')),
  consent_verified  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customers_phone ON customers(phone);

CREATE TABLE audio_assets (
  id            TEXT PRIMARY KEY,
  title         VARCHAR(120) NOT NULL,
  filename      VARCHAR(140) NOT NULL,
  stored_name   VARCHAR(140) NOT NULL UNIQUE,
  mime_type     VARCHAR(80) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  language      VARCHAR(8) NOT NULL CHECK (language IN ('en', 'ur', 'both')),
  category      VARCHAR(16) NOT NULL CHECK (category IN ('welcome', 'dtmf_1', 'dtmf_2', 'dtmf_3', 'fallback', 'general')),
  duration_sec  NUMERIC(8, 2) NULL,
  uploaded_by   VARCHAR(40) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ivr_configs (
  id                         SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  welcome_audio_id           TEXT NULL REFERENCES audio_assets(id) ON DELETE SET NULL,
  language                   VARCHAR(8) NOT NULL DEFAULT 'both' CHECK (language IN ('en', 'ur', 'both')),
  repeat_count               SMALLINT NOT NULL DEFAULT 1 CHECK (repeat_count BETWEEN 0 AND 5),
  dtmf_1_audio_id            TEXT NULL REFERENCES audio_assets(id) ON DELETE SET NULL,
  dtmf_2_audio_id            TEXT NULL REFERENCES audio_assets(id) ON DELETE SET NULL,
  dtmf_3_audio_id            TEXT NULL REFERENCES audio_assets(id) ON DELETE SET NULL,
  dtmf_1_label               VARCHAR(40) NOT NULL DEFAULT 'Sales',
  dtmf_2_label               VARCHAR(40) NOT NULL DEFAULT 'Support',
  dtmf_3_label               VARCHAR(40) NOT NULL DEFAULT 'Billing / Callback',
  fallback_audio_id          TEXT NULL REFERENCES audio_assets(id) ON DELETE SET NULL,
  consent_required           BOOLEAN NOT NULL DEFAULT TRUE,
  consent_disclosure_text    TEXT NOT NULL,
  recording_consent_required BOOLEAN NOT NULL DEFAULT TRUE,
  gateway_mode               VARCHAR(24) NOT NULL DEFAULT 'android_manual_only'
                             CHECK (gateway_mode IN ('gsm_hardware', 'carrier_sip', 'android_manual_only')),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE call_logs (
  id                      TEXT PRIMARY KEY,
  number                  VARCHAR(40) NOT NULL,
  customer_name           VARCHAR(120) NULL,
  device_id               TEXT NULL REFERENCES devices(id) ON DELETE SET NULL,
  ivr_flow                VARCHAR(160) NOT NULL,
  sim_slot                VARCHAR(16) NOT NULL CHECK (sim_slot IN ('SIM1', 'SIM2', 'UNASSIGNED')),
  operator_name           VARCHAR(120) NULL,
  phone_account_handle_id TEXT NULL,
  status                  VARCHAR(16) NOT NULL CHECK (status IN ('completed', 'failed', 'stopped', 'initiated', 'rejected')),
  mode                    VARCHAR(16) NOT NULL CHECK (mode IN ('live', 'simulation')),
  duration_sec            NUMERIC(10, 2) NOT NULL DEFAULT 0,
  consent_confirmed       BOOLEAN NOT NULL DEFAULT FALSE,
  initiated_by            VARCHAR(80) NOT NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_call_logs_created_at ON call_logs(created_at DESC);
CREATE INDEX idx_call_logs_number ON call_logs(number);

CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  actor       VARCHAR(80) NOT NULL,
  role        VARCHAR(24) NOT NULL,
  action      VARCHAR(64) NOT NULL,
  detail      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC);

CREATE TABLE system_settings (
  id                                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_gateway_url                    TEXT NOT NULL DEFAULT '',
  heartbeat_interval_sec                SMALLINT NOT NULL DEFAULT 20,
  reconnect_backoff_max_sec             SMALLINT NOT NULL DEFAULT 60,
  require_user_confirmation_before_dial BOOLEAN NOT NULL DEFAULT TRUE,
  default_sim_mode                      VARCHAR(8) NOT NULL DEFAULT 'ASK' CHECK (default_sim_mode IN ('SIM1', 'SIM2', 'ASK')),
  allowed_origins                       TEXT NOT NULL DEFAULT '',
  updated_at                            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
