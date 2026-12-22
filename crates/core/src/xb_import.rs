//! Restore the extension data in the same transaction as the legacy rows.
//! Never lower an existing meter, replace an enrolled key or resume an upgrade.
use crate::error::{AppError, AppResult};
use serde_json::Value;
use sqlx::PgConnection;
pub(crate) async fn restore(c: &mut PgConnection, xb: &Value) -> AppResult<()> {
    if xb.is_null() {
        return Ok(());
    }
    let bad = || AppError::validation("XB 迁移包关联数据不完整");
    let tables = xb.as_object().ok_or_else(bad)?;
    for (table, data) in tables {
        let n = data.as_array().ok_or_else(bad)?.len() as u64;
        let sql = match table.as_str() {
            "identity_relay_user_usage" => {
                "INSERT INTO identity_relay_user_usage(node_id,session_id,user_id,u,d) SELECT node_id,session_id,user_id,u,d FROM jsonb_to_recordset($1) AS r(node_id bigint,session_id uuid,user_id bigint,u bigint,d bigint) ON CONFLICT(node_id,session_id,user_id) DO UPDATE SET u=greatest(identity_relay_user_usage.u,excluded.u),d=greatest(identity_relay_user_usage.d,excluded.d)"
            }
            "identity_relay_usage_sessions" => {
                "INSERT INTO identity_relay_usage_sessions(node_id,session_id,u,d) SELECT node_id,session_id,u,d FROM jsonb_to_recordset($1) AS r(node_id bigint,session_id uuid,u bigint,d bigint) ON CONFLICT(node_id,session_id) DO UPDATE SET u=greatest(identity_relay_usage_sessions.u,excluded.u),d=greatest(identity_relay_usage_sessions.d,excluded.d)"
            }
            "identity_relay_certificates" => {
                "INSERT INTO identity_relay_certificates(node_id,machine_id,key_hash,certificate,expires_at) SELECT r.node_id,r.machine_id,r.key_hash,r.certificate,r.expires_at FROM jsonb_to_recordset($1) AS r(node_id bigint,machine_id bigint,key_hash text,certificate text,expires_at bigint) JOIN v2_server s ON s.id=r.node_id AND s.machine_id=r.machine_id ON CONFLICT(node_id) DO UPDATE SET key_hash=excluded.key_hash WHERE identity_relay_certificates.machine_id=excluded.machine_id AND identity_relay_certificates.key_hash=excluded.key_hash"
            }
            "v2_server" => {
                "UPDATE v2_server s SET relay_port=r.relay_port FROM jsonb_to_recordset($1) AS r(id bigint,relay_port int) WHERE s.id=r.id"
            }
            "v2_server_machine" => {
                "UPDATE v2_server_machine s SET agent_version=r.agent_version,upgrade_capable=coalesce(r.upgrade_capable,false),upgrade_status=r.upgrade_status FROM jsonb_to_recordset($1) AS r(id bigint,agent_version text,upgrade_capable boolean,upgrade_status jsonb) WHERE s.id=r.id AND coalesce(r.upgrade_status->>'state','failed') IN ('failed','succeeded')"
            }
            "v2_order" => {
                "UPDATE v2_order s SET coupon_use_reserved=r.coupon_use_reserved FROM jsonb_to_recordset($1) AS r(id bigint,coupon_use_reserved boolean) WHERE s.id=r.id"
            }
            "v2_custom_subscribe_templates"
            | "v2_mail_template_library"
            | "v2_subscribe_templates" => continue,
            _ => return Err(bad()),
        };
        if sqlx::query(sql)
            .bind(data)
            .execute(&mut *c)
            .await?
            .rows_affected()
            != n
        {
            return Err(bad());
        }
    }
    for (kind, library, slots) in [
        (
            "mail",
            "v2_mail_template_library",
            "v2_mail_template_library",
        ),
        (
            "subscription",
            "v2_custom_subscribe_templates",
            "v2_subscribe_templates",
        ),
    ] {
        let variants = xb[library]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        for row in variants {
            if kind == "mail" && row["label"] == "内置模板" {
                continue;
            }
            let slot = row[if kind == "mail" { "purpose" } else { "client" }]
                .as_str()
                .ok_or_else(bad)?;
            let n=sqlx::query("INSERT INTO xb_variants(kind,slot,id,label,subject,content) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(kind,id) DO UPDATE SET label=excluded.label,subject=excluded.subject,content=excluded.content WHERE xb_variants.slot=excluded.slot")
 .bind(kind).bind(slot).bind(row["id"].as_i64().ok_or_else(bad)?).bind(row["label"].as_str().ok_or_else(bad)?).bind(row["subject"].as_str()).bind(row["content"].as_str().ok_or_else(bad)?).execute(&mut *c).await?;
            if n.rows_affected() != 1 {
                return Err(bad());
            }
        }
        for row in xb[slots].as_array().into_iter().flatten() {
            if kind == "mail" && row["label"] != "内置模板" {
                continue;
            }
            let slot = row[if kind == "mail" { "purpose" } else { "name" }]
                .as_str()
                .ok_or_else(bad)?;
            let active = if row["active_custom_id"].is_null() {
                None
            } else {
                Some(row["active_custom_id"].as_i64().ok_or_else(bad)?)
            };
            sqlx::query("INSERT INTO xb_slots(kind,slot,active_id) VALUES($1,$2,$3) ON CONFLICT(kind,slot) DO UPDATE SET active_id=excluded.active_id").bind(kind).bind(slot).bind(active).execute(&mut *c).await?;
            if let Some(id) = active {
                let matches:bool=sqlx::query_scalar(if kind=="mail"{
 "SELECT EXISTS(SELECT FROM xb_variants v JOIN v2_mail_templates m ON m.name=v.slot AND m.content=v.content AND m.subject=v.subject WHERE v.kind='mail' AND v.id=$1 AND v.slot=$2)"
 }else{
 "SELECT EXISTS(SELECT FROM xb_variants v JOIN v2_subscribe_templates s ON s.name=v.slot AND s.content=v.content WHERE v.kind='subscription' AND v.id=$1 AND v.slot=$2)"
 }).bind(id).bind(slot).fetch_one(&mut *c).await?;
                if !matches {
                    return Err(bad());
                }
            }
        }
    }
    sqlx::query("SELECT setval(pg_get_serial_sequence('xb_variants','id'),greatest(coalesce(max(id),1),1),true) FROM xb_variants").execute(c).await?;
    Ok(())
}
