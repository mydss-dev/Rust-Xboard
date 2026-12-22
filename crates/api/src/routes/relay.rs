//! Identity relay. Authenticate machine and node again under lock before any mutation.
use chrono::Utc;
use openssl::{
    asn1::{Asn1Integer, Asn1Time},
    bn::BigNum,
    hash::MessageDigest,
    nid::Nid,
    pkey::PKey,
    x509::{
        X509, X509Req,
        extension::{BasicConstraints, ExtendedKeyUsage, KeyUsage, SubjectAlternativeName},
    },
};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use sqlx::{PgConnection, PgPool};
use std::collections::BTreeMap;
use uuid::Uuid;
use xboard_core::{
    auth::AuthenticatedNode,
    error::{AppError as E, AppResult},
    models::Server,
    services::{
        managed_routes::host_name,
        server::{extract_server_group_ids, resolve_effective_rate_bps, traffic_day_start},
    },
};
fn denied() -> E {
    E::Forbidden("无效的中继绑定".into())
}
fn invalid() -> E {
    E::validation("中继参数无效")
}
fn missing() -> E {
    E::business(503, 503, "中继签发服务不可用")
}
fn issuer() -> AppResult<X509> {
    let pem = std::fs::read(std::env::var_os("XBOARD_RELAY_ISSUER_CERT_FILE").ok_or_else(missing)?)
        .map_err(|_| missing())?;
    let ca = X509::from_pem(&pem).map_err(|_| missing())?;
    let now = Asn1Time::days_from_now(0).map_err(|_| missing())?;
    if ca.not_before() > now.as_ref() || ca.not_after() <= now.as_ref() {
        return Err(missing());
    }
    Ok(ca)
}
fn issue(csr: &X509Req, ca: &X509, name: &str) -> AppResult<(String, i64)> {
    let key = PKey::private_key_from_pem(
        &std::fs::read(std::env::var_os("XBOARD_RELAY_ISSUER_KEY_FILE").ok_or_else(missing)?)
            .map_err(|_| missing())?,
    )
    .map_err(|_| missing())?;
    let until = Asn1Time::days_from_now(366).map_err(|_| missing())?;
    if ca.not_after() < until.as_ref()
        || !ca.public_key().map_err(|_| missing())?.public_eq(&key)
        || !String::from_utf8_lossy(&ca.to_text().map_err(|_| missing())?)
            .lines()
            .any(|l| l.trim().starts_with("CA:TRUE"))
    {
        return Err(missing());
    }
    let now = Utc::now().timestamp();
    let expires = now + 365 * 86400;
    let make = || -> Result<_, openssl::error::ErrorStack> {
        let mut b = X509::builder()?;
        b.set_version(2)?;
        let serial = Asn1Integer::from_bn(&*BigNum::from_slice(Uuid::new_v4().as_bytes())?)?;
        b.set_serial_number(&serial)?;
        b.set_issuer_name(ca.subject_name())?;
        b.set_subject_name(csr.subject_name())?;
        b.set_pubkey(&*csr.public_key()?)?;
        b.set_not_before(&*Asn1Time::from_unix(now)?)?;
        b.set_not_after(&*Asn1Time::from_unix(expires)?)?;
        b.append_extension(BasicConstraints::new().critical().build()?)?;
        b.append_extension(KeyUsage::new().critical().digital_signature().build()?)?;
        b.append_extension(
            ExtendedKeyUsage::new()
                .server_auth()
                .client_auth()
                .build()?,
        )?;
        let dns = SubjectAlternativeName::new()
            .dns(name)
            .build(&b.x509v3_context(Some(ca), None))?;
        b.append_extension(dns)?;
        b.sign(&key, MessageDigest::sha256())?;
        b.build().to_pem()
    };
    Ok((
        String::from_utf8(make().map_err(|_| missing())?).map_err(|_| missing())?,
        expires,
    ))
}
async fn certificate(c: &mut PgConnection, node: i64, machine: i64, raw: &str) -> AppResult<Value> {
    let name = format!("node-{node}.relay.invalid");
    if raw.len() > 4096 {
        return Err(invalid());
    }
    let csr = X509Req::from_pem(raw.as_bytes()).map_err(|_| invalid())?;
    let key = csr.public_key().map_err(|_| invalid())?;
    if csr.subject_name().entries().count() != 1
        || !csr
            .subject_name()
            .entries_by_nid(Nid::COMMONNAME)
            .any(|v| v.data().as_slice() == name.as_bytes())
        || key.ec_key().map_err(|_| invalid())?.group().curve_name() != Some(Nid::X9_62_PRIME256V1)
        || !csr.verify(&key).unwrap_or(false)
    {
        return Err(invalid());
    }
    let hash = hex::encode(Sha256::digest(
        key.public_key_to_pem().map_err(|_| invalid())?,
    ));
    let prev:Option<(i64,String,String,i64)>=sqlx::query_as("SELECT machine_id,key_hash,certificate,expires_at FROM identity_relay_certificates WHERE node_id=$1 FOR UPDATE").bind(node).fetch_optional(&mut *c).await?;
    if let Some((m, h, pem, exp)) = prev {
        if m != machine || h != hash {
            return Err(E::business(409, 409, "中继身份变更，需要重新登记"));
        }
        if exp > Utc::now().timestamp() + 182 * 86400 {
            return Ok(json!({"certificate":pem,"expires_at":exp}));
        }
    }
    let (pem, exp) = issue(&csr, &issuer()?, &name)?;
    sqlx::query("INSERT INTO identity_relay_certificates (node_id,machine_id,key_hash,certificate,expires_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(node_id) DO UPDATE SET certificate=excluded.certificate,expires_at=excluded.expires_at").bind(node).bind(machine).bind(hash).bind(&pem).bind(exp).execute(c).await?;
    Ok(json!({"certificate":pem,"expires_at":exp}))
}
async fn profile(c: &mut PgConnection, id: i64, port: Option<i32>) -> AppResult<Value> {
    let rows:Vec<(i64,String,i32)>=sqlx::query_as("SELECT DISTINCT t.id,t.host,t.relay_port FROM v2_server s JOIN v2_server_route r ON s.route_ids @> jsonb_build_array(r.id) JOIN v2_server t ON t.id=r.exit_node_id JOIN v2_server_machine m ON t.machine_id=m.id WHERE s.id=$1 AND r.action='proxy_relay' AND t.enabled AND t.relay_port IS NOT NULL AND m.is_active AND t.id<>s.id").bind(id).fetch_all(&mut *c).await?;
    let mut targets = Map::new();
    let mut peers = Map::new();
    for (n, host, p) in rows {
        let h = host_name(&host)?;
        let address = if h.contains(':') {
            format!("[{h}]:{p}")
        } else {
            format!("{h}:{p}")
        };
        targets.insert(
            n.to_string(),
            json!({"address":address,"server_name":format!("node-{n}.relay.invalid")}),
        );
    }
    if port.is_none() && targets.is_empty() {
        return Ok(Value::Null);
    }
    let ca = issuer()?;
    if port.is_some() {
        let rows:Vec<(i64,String,String)>=sqlx::query_as("SELECT DISTINCT s.id,c.key_hash,c.certificate FROM v2_server s JOIN v2_server_machine m ON s.machine_id=m.id JOIN identity_relay_certificates c ON c.node_id=s.id AND c.machine_id=m.id JOIN v2_server_route r ON s.route_ids @> jsonb_build_array(r.id) WHERE s.enabled AND m.is_active AND r.action='proxy_relay' AND r.exit_node_id=$1 AND c.expires_at>extract(epoch from now())").bind(id).fetch_all(&mut *c).await?;
        let ca_key = ca.public_key().map_err(|_| missing())?;
        for (n, h, pem) in rows {
            let cert = X509::from_pem(pem.as_bytes()).map_err(|_| invalid())?;
            if !cert.verify(&ca_key).unwrap_or(false) {
                continue;
            }
            let pk = cert.public_key().map_err(|_| invalid())?;
            if hex::encode(Sha256::digest(
                pk.public_key_to_pem().map_err(|_| invalid())?,
            )) == h
            {
                peers.insert(
                    hex::encode(Sha256::digest(
                        pk.public_key_to_der().map_err(|_| invalid())?,
                    )),
                    json!(n),
                );
            }
        }
    }
    Ok(
        json!({"ca":String::from_utf8(ca.to_pem().map_err(|_|missing())?).map_err(|_|missing())?,"listen_port":port.unwrap_or_default(),"targets":targets,"peers":peers}),
    )
}
async fn users(c: &mut PgConnection, id: i64) -> AppResult<Value> {
    let rows:Vec<(i64,Value)>=sqlx::query_as("SELECT s.id,coalesce((SELECT jsonb_agg(u.id ORDER BY u.id) FROM v2_user u WHERE NOT banned AND u.u::numeric+u.d::numeric<u.transfer_enable AND (expired_at IS NULL OR expired_at>now()) AND u.group_id::text IN (SELECT jsonb_array_elements_text(s.group_ids)) AND u.group_id::text IN (SELECT jsonb_array_elements_text(t.group_ids))),'[]'::jsonb) FROM v2_server s JOIN v2_server_machine m ON m.id=s.machine_id CROSS JOIN v2_server t WHERE t.id=$1 AND s.enabled AND m.is_active AND s.id<>t.id AND s.relay_valid_until>now() AND t.relay_valid_until>now() AND t.relay_state->'listener'='true'::jsonb AND s.relay_state->'targets' @> jsonb_build_array(t.id) AND EXISTS(SELECT FROM v2_server_route r WHERE r.action='proxy_relay' AND r.exit_node_id=t.id AND s.route_ids @> jsonb_build_array(r.id))").bind(id).fetch_all(c).await?;
    Ok(json!({"sources":rows.into_iter().collect::<BTreeMap<_,_>>()}))
}

const LIMIT: i64 = 9007199254740991;
fn sample(v: &Value) -> AppResult<i64> {
    v.as_i64()
        .filter(|n| (0..=LIMIT).contains(n))
        .ok_or_else(invalid)
}
async fn usage(c: &mut PgConnection, node: &Server, data: &Value, per_user: bool) -> AppResult<()> {
    let sid =
        Uuid::parse_str(data["session_id"].as_str().ok_or_else(invalid)?).map_err(|_| invalid())?;
    let mut rows = BTreeMap::new();
    if per_user {
        let map = data["users"]
            .as_object()
            .filter(|m| !m.is_empty() && m.len() <= 200)
            .ok_or_else(invalid)?;
        for (k, p) in map {
            let uid = k.parse::<i64>().map_err(|_| invalid())?;
            if uid < 1 || uid.to_string() != *k || p.as_array().is_none_or(|a| a.len() != 2) {
                return Err(invalid());
            }
            rows.insert(uid, (sample(&p[0])?, sample(&p[1])?));
        }
    } else {
        rows.insert(0, (sample(&data["up"])?, sample(&data["down"])?));
    }
    let now = Utc::now();
    let rate = resolve_effective_rate_bps(node, now);
    let day = traffic_day_start(now);
    let groups = extract_server_group_ids(node);
    let (mut total_u, mut total_d) = (0i64, 0i64);
    for (uid, (u, d)) in rows {
        let (prev_u, prev_d): (i64, i64) = if per_user {
            sqlx::query("INSERT INTO identity_relay_user_usage(node_id,session_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING").bind(node.id).bind(sid).bind(uid).execute(&mut *c).await?;
            sqlx::query_as("SELECT u,d FROM identity_relay_user_usage WHERE node_id=$1 AND session_id=$2 AND user_id=$3 FOR UPDATE").bind(node.id).bind(sid).bind(uid).fetch_one(&mut *c).await?
        } else {
            sqlx::query("INSERT INTO identity_relay_usage_sessions(node_id,session_id) VALUES($1,$2) ON CONFLICT DO NOTHING").bind(node.id).bind(sid).execute(&mut *c).await?;
            sqlx::query_as("SELECT u,d FROM identity_relay_usage_sessions WHERE node_id=$1 AND session_id=$2 FOR UPDATE").bind(node.id).bind(sid).fetch_one(&mut *c).await?
        };
        let (du, dd) = ((u - prev_u).max(0), (d - prev_d).max(0));
        if du == 0 && dd == 0 {
            continue;
        }
        total_u += du;
        total_d += dd;
        if per_user {
            sqlx::query("UPDATE identity_relay_user_usage SET u=u+$4,d=d+$5 WHERE node_id=$1 AND session_id=$2 AND user_id=$3").bind(node.id).bind(sid).bind(uid).bind(du).bind(dd).execute(&mut *c).await?;
            let charge = |n: i64| {
                i64::try_from(i128::from(n) * i128::from(rate) / 10000).map_err(|_| invalid())
            };
            let (up, down) = (charge(du)?, charge(dd)?);
            let updated=sqlx::query("UPDATE v2_user u SET u=u.u+$1,d=u.d+$2,t=now() WHERE u.id=$3 AND u.group_id=ANY($4) AND EXISTS(SELECT FROM v2_server s JOIN v2_server_machine m ON s.machine_id=m.id JOIN v2_server_route r ON s.route_ids @> jsonb_build_array(r.id) WHERE s.enabled AND m.is_active AND r.action='proxy_relay' AND r.exit_node_id=$5 AND u.group_id::text IN (SELECT jsonb_array_elements_text(s.group_ids)))").bind(up).bind(down).bind(uid).bind(&groups).bind(node.id).execute(&mut *c).await?;
            if updated.rows_affected() == 1 {
                sqlx::query("INSERT INTO v2_stat_user(user_id,server_rate_bps,u,d,record_type,record_at,created_at,updated_at) VALUES($1,$2,$3,$4,'d',$5,now(),now()) ON CONFLICT(user_id,server_rate_bps,record_type,record_at) DO UPDATE SET u=v2_stat_user.u+excluded.u,d=v2_stat_user.d+excluded.d,updated_at=now()").bind(uid).bind(rate).bind(up).bind(down).bind(day).execute(&mut *c).await?;
            }
        } else {
            sqlx::query("UPDATE identity_relay_usage_sessions SET u=u+$3,d=d+$4 WHERE node_id=$1 AND session_id=$2").bind(node.id).bind(sid).bind(du).bind(dd).execute(&mut *c).await?;
        }
    }
    if total_u > 0 || total_d > 0 {
        sqlx::query("UPDATE v2_server SET u=u+$2,d=d+$3 WHERE id=$1")
            .bind(node.id)
            .bind(total_u)
            .bind(total_d)
            .execute(&mut *c)
            .await?;
        sqlx::query("INSERT INTO v2_stat_server(server_id,server_type,u,d,record_type,record_at,created_at,updated_at) VALUES($1,$2,$3,$4,'d',$5,now(),now()) ON CONFLICT(server_id,server_type,record_type,record_at) DO UPDATE SET u=v2_stat_server.u+excluded.u,d=v2_stat_server.d+excluded.d,updated_at=now()").bind(node.id).bind(&node.server_type).bind(total_u).bind(total_d).bind(day).execute(&mut *c).await?;
    }
    Ok(())
}

pub async fn run(db: &PgPool, auth: &AuthenticatedNode, kind: u8, data: Value) -> AppResult<Value> {
    let machine = auth.machine.as_ref().ok_or_else(denied)?;
    let id = auth.require_node()?.id;
    let mut tx = db.begin().await?;
    let node:Server=sqlx::query_as("SELECT s.* FROM v2_server s JOIN v2_server_machine m ON s.machine_id=m.id WHERE s.id=$1 AND m.id=$2 AND m.token=$3 AND s.enabled AND m.is_active FOR UPDATE OF s FOR SHARE OF m").bind(id).bind(machine.id).bind(&machine.token).fetch_optional(&mut *tx).await?.ok_or_else(denied)?;
    let port: Option<i32> = sqlx::query_scalar("SELECT relay_port FROM v2_server WHERE id=$1")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    let v = match kind {
        0 => json!({"profile":profile(&mut tx,id,port).await?}),
        1 => {
            if port.is_none()&&!sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT FROM v2_server_route WHERE id=ANY($1) AND action='proxy_relay')").bind(&node.route_ids.0).fetch_one(&mut *tx).await?{return Err(denied())}
            certificate(
                &mut tx,
                id,
                machine.id,
                data["csr"].as_str().ok_or_else(invalid)?,
            )
            .await?
        }
        _ if port.is_none() => return Err(denied()),
        2 => users(&mut tx, id).await?,
        3 | 4 => {
            usage(&mut tx, &node, &data, kind == 4).await?;
            json!({"data":true})
        }
        _ => return Err(invalid()),
    };
    tx.commit().await?;
    Ok(v)
}

pub async fn readiness(
    db: &PgPool,
    auth: &AuthenticatedNode,
    state: &Value,
    ttl: i64,
) -> AppResult<()> {
    let Some(m) = &auth.machine else {
        return Ok(());
    };
    let n = auth.require_node()?;
    let allowed:Vec<i64>=sqlx::query_scalar("SELECT DISTINCT exit_node_id FROM v2_server_route WHERE id=ANY($1) AND action='proxy_relay' AND exit_node_id IS NOT NULL").bind(&n.route_ids.0).fetch_all(db).await?;
    let now = Utc::now().timestamp();
    let targets: Vec<_> = state["targets"]
        .as_array()
        .into_iter()
        .flatten()
        .take(128)
        .filter_map(Value::as_i64)
        .filter(|t| allowed.contains(t))
        .collect();
    let mut checks = Map::new();
    for target in allowed.into_iter().take(128) {
        let k = target.to_string();
        let v = &state["link_checks"][&k];
        if let (
            Some(status @ ("ok" | "unreachable" | "certificate" | "handshake_failed")),
            Some(at),
        ) = (
            v["state"].as_str(),
            v["checked_at"]
                .as_i64()
                .filter(|t| *t > 0 && *t <= now + 300),
        ) {
            let last = if status == "ok" {
                Some(at)
            } else {
                v["last_success_at"].as_i64().filter(|t| *t > 0 && *t <= at)
            };
            checks.insert(k,json!({"state":status,"checked_at":at.min(now),"last_success_at":last.map(|l|l.min(now))}));
        }
    }
    sqlx::query("UPDATE v2_server s SET relay_state=$1,relay_valid_until=now()+$2*interval '1 second' FROM v2_server_machine m WHERE s.id=$3 AND s.enabled AND s.machine_id=m.id AND m.id=$4 AND m.is_active AND m.token=$5").bind(json!({"listener":state["listener"]==true,"targets":targets,"link_checks":checks})).bind(ttl.clamp(30,3600) as f64).bind(n.id).bind(m.id).bind(&m.token).execute(db).await?;
    Ok(())
}
