//! Resolve managed routes only for authenticated node configuration responses.
use super::server::extract_server_group_ids;
use crate::{
    error::{AppError as E, AppResult},
    models::Server,
};
use serde_json::{Map, Value, json};
use sqlx::PgPool;
use std::collections::BTreeMap;

pub fn host_name(input: &str) -> AppResult<String> {
    let host = input.trim().trim_matches(['[', ']']);
    if host.parse::<std::net::IpAddr>().is_err()
        && (host.len() > 253
            || !host.split('.').all(|l| {
                !l.is_empty()
                    && l.len() <= 63
                    && !l.starts_with('-')
                    && !l.ends_with('-')
                    && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            }))
    {
        return Err(E::validation("出口地址无效"));
    }
    Ok(host.to_owned())
}
pub async fn outbound(db: &PgPool, target: i64, user: i64) -> AppResult<Value> {
    let node: Server =
        sqlx::query_as("SELECT * FROM v2_server WHERE id=$1 AND enabled AND type='vless'")
            .bind(target)
            .fetch_optional(db)
            .await?
            .ok_or_else(|| E::validation("请选择有效 VLESS 出口"))?;
    let p = &node.protocol_settings.0;
    let tls = p
        .get("tls")
        .map(|t| {
            t.as_i64()
                .or_else(|| t.as_str()?.parse().ok())
                .unwrap_or(-1)
        })
        .unwrap_or(0);
    if !matches!(p["network"].as_str(), None | Some("" | "tcp"))
        || !(0..=2).contains(&tls)
        || ["/encryption/enabled", "/tls_settings/ech/enabled"]
            .iter()
            .any(|k| {
                p.pointer(k)
                    .is_some_and(|b| !b.is_null() && b != false && b != 0)
            })
    {
        return Err(E::validation("出口仅支持 TCP、TLS 或 Reality"));
    }
    let host = host_name(&node.host)?;
    let port = node
        .port
        .parse::<u16>()
        .ok()
        .filter(|p| *p > 0)
        .ok_or_else(|| E::validation("出口需要固定端口"))?;
    let uuid:uuid::Uuid=sqlx::query_scalar("SELECT uuid FROM v2_user WHERE id=$1 AND group_id=ANY($2) AND NOT banned AND u::numeric+d::numeric<transfer_enable AND (expired_at IS NULL OR expired_at>now())")
 .bind(user).bind(extract_server_group_ids(&node)).fetch_optional(db).await?.ok_or_else(||E::validation("出口账号无权限"))?;
    let mut settings = json!({"server":host,"server_port":port,"uuid":uuid});
    if p["flow"].as_str().is_some_and(|v| !v.is_empty()) {
        settings["flow"] = p["flow"].clone();
    }
    if tls == 1 {
        settings["tls"] = json!({"enabled":true,"server_name":p["tls_settings"]["server_name"].as_str().filter(|v|!v.is_empty()).unwrap_or(&host)})
    }
    if tls == 2 {
        let r = &p["reality_settings"];
        if ["server_name", "public_key"]
            .iter()
            .any(|k| r[*k].as_str().is_none_or(str::is_empty))
        {
            return Err(E::validation("缺少 Reality 服务名或公钥"));
        }
        settings["tls"] = json!({"enabled":true,"server_name":r["server_name"],"utls":{"enabled":true,"fingerprint":p["utls"]["fingerprint"].as_str().unwrap_or("chrome")},"reality":{"enabled":true,"public_key":r["public_key"],"short_id":r["short_id"].as_str().unwrap_or("")}});
    }
    Ok(json!({"protocol":"vless","tag":format!("xboard-exit-{target}-{user}"),"settings":settings}))
}
pub async fn expand(
    pool: Option<&PgPool>,
    source: i64,
    cfg: &mut Map<String, Value>,
) -> AppResult<()> {
    let mut generated = BTreeMap::new();
    let Some(routes) = cfg.get_mut("routes").and_then(Value::as_array_mut) else {
        return Ok(());
    };
    for rule in routes {
        if !matches!(rule["action"].as_str(), Some("proxy_node" | "proxy_relay")) {
            continue;
        }
        let action = rule["action"].take();
        rule["action"] = json!("block");
        rule["action_value"] = Value::Null;
        let Some(db) = pool else { continue };
        // Keep the configured relay outbound stable across runtime readiness changes.
        // The node's authenticated relay runtime and exit user assignments fail closed
        // until ready; a transient block config must not be stuck in a WS client.
        let link:Option<(i64,Option<i64>,Option<i32>)>=sqlx::query_as("SELECT r.exit_node_id,r.exit_user_id,t.relay_port FROM v2_server_route r JOIN v2_server s ON s.id=$2 JOIN v2_server t ON t.id=r.exit_node_id WHERE r.id=$1 AND s.enabled AND t.enabled AND s.id<>t.id AND s.route_ids @> jsonb_build_array(r.id) AND r.action=$3 AND (r.action='proxy_node' OR (t.relay_port BETWEEN 1 AND 65535 AND EXISTS(SELECT FROM v2_server_machine WHERE id=s.machine_id AND is_active) AND EXISTS(SELECT FROM v2_server_machine WHERE id=t.machine_id AND is_active)))")
 .bind(rule["id"].as_i64()).bind(source).bind(action.as_str()).fetch_optional(db).await?;
        let Some((target, user, port)) = link else {
            continue;
        };
        let ob = if action == "proxy_node" {
            match outbound(db, target, user.unwrap_or(0)).await {
                Ok(v) => v,
                Err(E::Validation { .. }) => continue,
                Err(err) => return Err(err),
            }
        } else if let Some(port) = port {
            json!({"tag":format!("xboard-relay-{target}"),"protocol":"identity-relay","settings":{"exit_node_id":target,"connect_port":port}})
        } else {
            continue;
        };
        let tag = ob["tag"].as_str().unwrap_or_default().to_owned();
        rule["action"] = json!("proxy");
        rule["action_value"] = json!(tag);
        generated.insert(tag, ob);
    }
    if !generated.is_empty() {
        let out = cfg
            .entry("custom_outbounds")
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .ok_or_else(|| E::validation("出站配置无效"))?;
        if out
            .iter()
            .any(|v| v["tag"].as_str().is_some_and(|t| generated.contains_key(t)))
        {
            return Err(E::validation("出站标签冲突"));
        }
        out.extend(generated.into_values());
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn unbound_routes_are_blocked() {
        let mut cfg = Map::new();
        cfg.insert("routes".into(),json!([{"id":1,"action":"proxy_relay"},{"id":2,"action":"proxy_node"},{"id":3,"action":"direct"}]));
        expand(None, 1, &mut cfg).await.unwrap();
        assert_eq!(cfg["routes"][0]["action"], "block");
        assert_eq!(cfg["routes"][1]["action"], "block");
        assert_eq!(cfg["routes"][2]["action"], "direct");
        assert!(host_name("bad/host").is_err());
        assert_eq!(host_name("[::1]").unwrap(), "::1");
    }
}
