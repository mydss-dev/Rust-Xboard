ALTER TABLE v2_order ADD COLUMN period_started_at TIMESTAMPTZ;

-- Older reporters stored percentage * 10000. Tag old rows without rewriting them.
ALTER TABLE v2_server_machine_load_history ADD COLUMN cpu_units_per_percent SMALLINT NOT NULL DEFAULT 10000;
-- Keep legacy default for rollback; current reporter and importer explicitly write 100.
ALTER TABLE v2_server_machine_load_history ADD CONSTRAINT machine_cpu_units CHECK (cpu_units_per_percent IN (100, 10000)) NOT VALID;

-- Dashboard must not retain a disconnected node for the legacy 24h lease.
UPDATE v2_server_runtime_state
SET last_check_at = greatest(last_check_at, floor(extract(epoch FROM ws_alive_until))::bigint - 86400),
    ws_alive_until = NULL
WHERE ws_alive_until IS NOT NULL AND ws_alive_until <= now() + interval '24 hours';
