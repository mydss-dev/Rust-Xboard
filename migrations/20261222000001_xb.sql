-- XBoard extensions. Existing installations keep their effective templates.
ALTER TABLE v2_order ADD COLUMN coupon_use_reserved boolean;
ALTER TABLE v2_server ADD COLUMN relay_port integer CHECK (relay_port BETWEEN 1 AND 65535),
 ADD COLUMN relay_state jsonb, ADD COLUMN relay_valid_until timestamptz;
ALTER TABLE v2_server_route ADD COLUMN exit_node_id bigint REFERENCES v2_server(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 ADD COLUMN exit_user_id bigint REFERENCES v2_user(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX xb_exit ON v2_server_route(exit_node_id);
ALTER TABLE v2_server_machine ADD COLUMN agent_version text, ADD COLUMN upgrade_capable boolean NOT NULL DEFAULT false, ADD COLUMN upgrade_status jsonb;
CREATE TABLE identity_relay_certificates (
 node_id bigint PRIMARY KEY REFERENCES v2_server(id) ON DELETE CASCADE,
 machine_id bigint NOT NULL REFERENCES v2_server_machine(id) ON DELETE CASCADE,
 key_hash text NOT NULL, certificate text NOT NULL, expires_at bigint NOT NULL
);
CREATE TABLE identity_relay_user_usage (
 node_id bigint NOT NULL, session_id uuid NOT NULL, user_id bigint NOT NULL,
 u bigint NOT NULL DEFAULT 0 CHECK(u>=0), d bigint NOT NULL DEFAULT 0 CHECK(d>=0),
 PRIMARY KEY(node_id,session_id,user_id)
);
CREATE TABLE identity_relay_usage_sessions (
 node_id bigint NOT NULL, session_id uuid NOT NULL,
 u bigint NOT NULL DEFAULT 0 CHECK(u>=0), d bigint NOT NULL DEFAULT 0 CHECK(d>=0),
 PRIMARY KEY(node_id,session_id)
);
CREATE TABLE xb_variants (
 kind text NOT NULL CHECK(kind in ('mail','subscription')), slot text NOT NULL,
 id bigserial, label varchar(80) NOT NULL CHECK(label <> '内置模板'),
 subject varchar(255), content text NOT NULL,
 PRIMARY KEY(kind,id), UNIQUE(kind,slot,label), UNIQUE(kind,slot,id)
);
CREATE TABLE xb_slots (
 kind text NOT NULL, slot text NOT NULL, active_id bigint, PRIMARY KEY(kind,slot),
 FOREIGN KEY(kind,slot,active_id) REFERENCES xb_variants(kind,slot,id)
);
INSERT INTO xb_variants(kind,slot,label,subject,content)
 SELECT 'mail',name,'迁移模板',subject,content FROM v2_mail_templates
 UNION ALL SELECT 'subscription',name,'迁移模板',NULL,content FROM v2_subscribe_templates WHERE coalesce(content,'') <> '';
INSERT INTO xb_slots SELECT kind,slot,id FROM xb_variants;

CREATE FUNCTION xb_rebind() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.machine_id IS DISTINCT FROM OLD.machine_id OR NOT coalesce(NEW.enabled,false) THEN
  DELETE FROM identity_relay_certificates WHERE node_id=OLD.id;
  NEW.relay_state=NULL; NEW.relay_valid_until=NULL;
 END IF;
 IF NEW.relay_port IS DISTINCT FROM OLD.relay_port OR NEW.route_ids IS DISTINCT FROM OLD.route_ids THEN
  NEW.relay_state=NULL; NEW.relay_valid_until=NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER xb_rebind BEFORE UPDATE OF machine_id,enabled,relay_port,route_ids ON v2_server FOR EACH ROW EXECUTE FUNCTION xb_rebind();
CREATE FUNCTION xb_machine_reset() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.token IS DISTINCT FROM NEW.token OR NOT NEW.is_active THEN
  NEW.upgrade_status=NULL; NEW.upgrade_capable=false;
  UPDATE v2_server SET relay_state=NULL,relay_valid_until=NULL WHERE machine_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER xb_machine_reset BEFORE UPDATE OF token,is_active ON v2_server_machine FOR EACH ROW EXECUTE FUNCTION xb_machine_reset();

-- Deferred checks see the final graph, including bulk imports.
CREATE FUNCTION xb_check_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM v2_server_route r LEFT JOIN v2_server t ON t.id=r.exit_node_id
  WHERE (r.action IN ('proxy_relay','proxy_node') AND (t.id IS NULL OR
    (r.action='proxy_relay' AND (t.relay_port IS NULL OR t.machine_id IS NULL)) OR
    (r.action='proxy_node' AND (t.type<>'vless' OR r.exit_user_id IS NULL OR EXISTS(
        SELECT FROM v2_server_route r2 WHERE r2.action='proxy_node' AND t.route_ids @> jsonb_build_array(r2.id)
    ))) OR t.route_ids @> jsonb_build_array(r.id)))
 ) THEN RAISE EXCEPTION 'invalid managed route binding'; END IF;
 IF EXISTS(SELECT FROM v2_server a LEFT JOIN v2_server b ON b.machine_id=a.machine_id
   WHERE a.relay_port IS NOT NULL AND (a.machine_id IS NULL OR b.server_port=a.relay_port OR
     (b.id<>a.id AND b.relay_port=a.relay_port))) THEN RAISE EXCEPTION 'invalid or conflicting relay port'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER xb_check_route AFTER INSERT OR UPDATE ON v2_server_route DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION xb_check_links();
CREATE CONSTRAINT TRIGGER xb_check_server AFTER INSERT OR UPDATE OF relay_port,route_ids,machine_id,server_port,type ON v2_server DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION xb_check_links();

