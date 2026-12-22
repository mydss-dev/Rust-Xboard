-- Supersede the original relay-only comparison without modifying applied migrations.
CREATE OR REPLACE FUNCTION xb_check_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM v2_server_route r LEFT JOIN v2_server t ON t.id=r.exit_node_id
  WHERE (r.action IN ('proxy_relay','proxy_node') AND (t.id IS NULL OR
    (r.action='proxy_relay' AND (t.relay_port IS NULL OR t.machine_id IS NULL)) OR
    (r.action='proxy_node' AND (t.type<>'vless' OR r.exit_user_id IS NULL OR EXISTS(
        SELECT FROM v2_server_route r2 WHERE r2.action='proxy_node' AND t.route_ids @> jsonb_build_array(r2.id)
    ))) OR t.route_ids @> jsonb_build_array(r.id)))
 ) THEN RAISE EXCEPTION 'invalid managed route binding'; END IF;
 RETURN NULL;
END $$;

-- Use a unique reservation per (host, transport, port). PostgreSQL arbitrates
-- races even when two nodes are the first listeners on a host.
CREATE TABLE xb_listener_ports (
    server_id bigint NOT NULL REFERENCES v2_server(id) ON DELETE CASCADE,
    machine_id bigint NOT NULL,
    transport text NOT NULL,
    port integer NOT NULL,
    CONSTRAINT xb_listener_unique UNIQUE(machine_id, transport, port) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX xb_listener_server ON xb_listener_ports(server_id);

CREATE FUNCTION xb_reserve_ports() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    transports text[];
    bounds text[];
BEGIN
    IF NEW.server_port NOT BETWEEN 1 AND 65535 THEN
        RAISE EXCEPTION 'invalid server port' USING ERRCODE='23514',CONSTRAINT='xb_listener_range';
    END IF;
    transports := CASE
        WHEN NEW.type IN ('tuic','hysteria','hysteria2') THEN ARRAY['udp']
        WHEN NEW.type IN ('shadowsocks','socks') THEN ARRAY['tcp','udp']
        WHEN NEW.type='mieru' AND lower(NEW.protocol_settings->>'transport')='udp' THEN ARRAY['udp']
        WHEN NEW.type IN ('vless','vmess','trojan') AND lower(NEW.protocol_settings->>'network') IN ('kcp','mkcp') THEN ARRAY['udp']
        ELSE ARRAY['tcp'] END;
    IF NEW.relay_port IS NOT NULL THEN
        IF NEW.machine_id IS NULL OR (NEW.server_port=NEW.relay_port AND 'tcp'=ANY(transports)) THEN
            RAISE EXCEPTION 'invalid relay listener' USING ERRCODE='23514',CONSTRAINT='xb_listener_relay';
        END IF;
        FOR bounds IN SELECT regexp_match(part,'^\s*(\d+)(?:\s*[-:]\s*(\d+))?\s*$')
                      FROM regexp_split_to_table(NEW.port, '[;,]') AS part LOOP
            IF NEW.relay_port BETWEEN bounds[1]::numeric AND coalesce(bounds[2],bounds[1])::numeric THEN
                RAISE EXCEPTION 'relay overlaps connection port' USING ERRCODE='23514',CONSTRAINT='xb_listener_relay';
            END IF;
        END LOOP;
    END IF;
    DELETE FROM xb_listener_ports WHERE server_id=NEW.id;
    IF NEW.enabled AND NEW.machine_id IS NOT NULL THEN
        INSERT INTO xb_listener_ports SELECT NEW.id,NEW.machine_id,unnest(transports),NEW.server_port;
        IF NEW.relay_port IS NOT NULL THEN
            INSERT INTO xb_listener_ports VALUES(NEW.id,NEW.machine_id,'tcp',NEW.relay_port);
        END IF;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER xb_ports AFTER INSERT OR UPDATE OF machine_id,enabled,server_port,relay_port,port,type,protocol_settings
ON v2_server FOR EACH ROW EXECUTE FUNCTION xb_reserve_ports();
-- Populate existing listener reservations, failing atomically on an ambiguous binding.
UPDATE v2_server SET enabled=enabled;
