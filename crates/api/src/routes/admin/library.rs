use crate::{
    extractors::{AdminUser, FlexibleBody},
    response::{ApiEnvelope, ApiResult},
    state::AppState,
};
use axum::{
    Json,
    extract::{Query, State},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use utoipa_axum::{router::OpenApiRouter, routes};
use xboard_core::{
    error::{AppError as E, AppResult},
    services::admin::{default_mail_content, default_mail_subject},
};
use xboard_protocols::templates::*;

const BUILTIN: &str = "内置模板";
const SUB: &str = "subscription";
const CLIENTS: [&str; 6] = [
    "singbox",
    "clash",
    "clashmeta",
    "stash",
    "surge",
    "surfboard",
];
const MAIL: [&str; 5] = [
    "verify",
    "notify",
    "remindExpire",
    "remindTraffic",
    "mailLogin",
];
type Reply = ApiResult<Json<ApiEnvelope<Value>>>;
fn conflict() -> E {
    E::business(409, 409, "模板已变化，请刷新并确认")
}
fn id(v: &Value) -> AppResult<Option<i64>> {
    if v.is_null() {
        return Ok(None);
    }
    v.as_i64()
        .or_else(|| v.as_str()?.parse().ok())
        .filter(|x| *x > 0)
        .map(Some)
        .ok_or_else(|| E::validation("无效的模板 ID"))
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
fn validate(slot: &str, content: &str, vars: &[String]) -> AppResult<()> {
    let valid = match slot {
        "singbox" => {
            serde_json::from_str::<Value>(content).is_ok_and(|v| v["outbounds"].is_array())
        }
        "clash" | "clashmeta" | "stash" => {
            serde_saphyr::from_str::<Value>(content).is_ok_and(|v| {
                ["proxies", "proxy-groups", "rules"]
                    .iter()
                    .all(|k| v.get(*k).is_some_and(|x| x.is_null() || x.is_array()))
            })
        }
        "surge" | "surfboard" => ["[proxy]", "[rule]"]
            .iter()
            .all(|k| content.lines().any(|l| l.trim().eq_ignore_ascii_case(k))),
        _ => vars
            .iter()
            .all(|k| content.contains(&format!("{{{{{k}}}}}"))),
    };
    if content.trim().is_empty() || content.chars().count() > 500000 || !valid {
        return Err(E::validation("请检查模板格式、长度和必需变量"));
    }
    Ok(())
}
#[derive(sqlx::FromRow)]
struct Variant {
    id: Option<i64>,
    label: String,
    subject: Option<String>,
    content: String,
}
impl Variant {
    fn rev(&self) -> String {
        hex::encode(Sha256::digest(
            json!([self.label, self.subject, self.content]).to_string(),
        ))
    }
    fn item(&self, slot: &str, active: Option<i64>, title: &str) -> Value {
        let mut v = json!({"id":self.id,"active":self.id==active,"revision":self.rev()});
        if title.is_empty() {
            v["client"] = json!(slot);
            v["name"] = json!(self.label);
        } else {
            v["name"] = json!(slot);
            v["purpose_label"] = json!(title);
            v["label"] = json!(self.label);
        }
        v
    }
}
pub(crate) async fn run(s: &AppState, kind: &str, op: &str, q: Value) -> AppResult<Value> {
    let core = s
        .core
        .as_ref()
        .ok_or_else(|| E::business(503, 503, "数据库未就绪"))?;
    let mail = kind == "mail";
    let keys: &[&str] = if mail { &MAIL } else { &CLIENTS };
    let slot = text(&q, if mail { "name" } else { "client" });
    let mut result = vec![];
    if op != "list" && !keys.contains(&slot) {
        return Err(E::validation("模板类型无效"));
    }
    for &key in keys {
        if op != "list" && key != slot {
            continue;
        }
        let mut title = String::new();
        let mut vars = vec![];
        let mut optional = vec![];
        let (subject, body) = if mail {
            let meta = core.admin.get_mail_template(key).await?;
            title = meta.label;
            vars = meta.required_vars;
            optional = meta.optional_vars;
            (
                Some(default_mail_subject(
                    &core.settings.get_string("app_name", "XBoard").await?,
                    key,
                )),
                default_mail_content(key),
            )
        } else {
            (
                None,
                match key {
                    "singbox" => DEFAULT_SINGBOX_JSON,
                    "surge" => DEFAULT_SURGE_CONF,
                    "surfboard" => DEFAULT_SURFBOARD_CONF,
                    _ => DEFAULT_CLASH_YAML,
                }
                .to_owned(),
            )
        };
        let mut tx = core.db.begin().await?;
        let write = matches!(op, "save" | "activate" | "drop");
        let active: Option<i64> = if write {
            sqlx::query("INSERT INTO xb_slots(kind,slot) VALUES($1,$2) ON CONFLICT DO NOTHING")
                .bind(kind)
                .bind(key)
                .execute(&mut *tx)
                .await?;
            sqlx::query_scalar(
                "SELECT active_id FROM xb_slots WHERE kind=$1 AND slot=$2 FOR UPDATE",
            )
            .bind(kind)
            .bind(key)
            .fetch_one(&mut *tx)
            .await?
        } else {
            sqlx::query_scalar::<_, Option<i64>>(
                "SELECT active_id FROM xb_slots WHERE kind=$1 AND slot=$2",
            )
            .bind(kind)
            .bind(key)
            .fetch_optional(&mut *tx)
            .await?
            .flatten()
        };
        let mut all = vec![Variant {
            id: None,
            label: BUILTIN.into(),
            subject,
            content: body,
        }];
        all.extend(sqlx::query_as::<_,Variant>("SELECT id,label,subject,content FROM xb_variants WHERE kind=$1 AND slot=$2 ORDER BY id").bind(kind).bind(key).fetch_all(&mut *tx).await?);
        if op == "list" {
            result.extend(all.iter().map(|r| r.item(key, active, &title)));
            tx.commit().await?;
            continue;
        }
        let wanted = id(&q["id"])?;
        let mut row = all
            .iter()
            .find(|r| r.id == wanted)
            .ok_or_else(|| E::NotFound("模板不存在".into()))?;
        if op == "get" {
            let mut v = row.item(key, active, &title);
            v["content"] = json!(row.content);
            if mail {
                v["subject"] = json!(row.subject);
                v["required_vars"] = json!(vars);
                v["optional_vars"] = json!(optional);
            }
            tx.commit().await?;
            return Ok(v);
        }
        if (op != "save" || wanted.is_some()) && text(&q, "revision") != row.rev() {
            return Err(conflict());
        }
        let mut selected = active;
        let mut saved;
        match op {
            "drop" => {
                if wanted.is_none() || wanted == active {
                    return Err(E::validation("不能删除内置或正在使用的模板"));
                }
                sqlx::query("DELETE FROM xb_variants WHERE kind=$1 AND slot=$2 AND id=$3")
                    .bind(kind)
                    .bind(key)
                    .bind(wanted)
                    .execute(&mut *tx)
                    .await?;
                tx.commit().await?;
                return Ok(json!(true));
            }
            "activate" => {
                if q.get("id").is_none()
                    || q.get("expected_active_id").is_none()
                    || id(&q["expected_active_id"])? != active
                {
                    return Err(conflict());
                }
                selected = wanted;
            }
            "save" => {
                if wanted.is_some()
                    && wanted == active
                    && q["confirm_active"] != true
                    && q["confirm_active"] != 1
                {
                    return Err(conflict());
                }
                let label = text(&q, if mail { "label" } else { "name" }).trim();
                let subj = text(&q, "subject").trim();
                if label.is_empty()
                    || label == BUILTIN
                    || label.chars().count() > 80
                    || all.iter().any(|r| r.id != wanted && r.label == label)
                    || (mail
                        && (subj.is_empty()
                            || subj.chars().count() > 255
                            || subj.contains(['\n', '\r'])))
                {
                    return Err(E::validation("名称或主题无效，或存在同名模板"));
                }
                saved = Variant {
                    id: wanted,
                    label: label.to_owned(),
                    subject: mail.then(|| subj.to_owned()),
                    content: text(&q, "content").to_owned(),
                };
                validate(key, &saved.content, &vars)?;
                let mut query=sqlx::query_scalar::<_,i64>(if wanted.is_some(){"UPDATE xb_variants SET label=$3,subject=$4,content=$5 WHERE kind=$1 AND slot=$2 AND id=$6 RETURNING id"}else{"INSERT INTO xb_variants(kind,slot,label,subject,content) VALUES($1,$2,$3,$4,$5) RETURNING id"}).bind(kind).bind(key).bind(&saved.label).bind(&saved.subject).bind(&saved.content);
                if let Some(n) = wanted {
                    query = query.bind(n)
                }
                saved.id = Some(query.fetch_one(&mut *tx).await?);
                row = &saved;
            }
            _ => return Err(E::validation("操作无效")),
        }
        let effective = selected == row.id;
        if effective {
            if row.id.is_some() {
                validate(key, &row.content, &vars)?
            }
            sqlx::query("UPDATE xb_slots SET active_id=$3 WHERE kind=$1 AND slot=$2")
                .bind(kind)
                .bind(key)
                .bind(selected)
                .execute(&mut *tx)
                .await?;
            if !mail {
                sqlx::query("INSERT INTO v2_subscribe_templates(name,content) VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET content=excluded.content,updated_at=now()").bind(key).bind(&row.content).execute(&mut *tx).await?;
            } else if row.id.is_none() {
                sqlx::query("DELETE FROM v2_mail_templates WHERE name=$1")
                    .bind(key)
                    .execute(&mut *tx)
                    .await?;
            } else {
                sqlx::query("INSERT INTO v2_mail_templates(name,subject,content) VALUES($1,$2,$3) ON CONFLICT(name) DO UPDATE SET subject=excluded.subject,content=excluded.content,updated_at=now()").bind(key).bind(&row.subject).bind(&row.content).execute(&mut *tx).await?;
            }
        }
        tx.commit().await?;
        if effective {
            if mail {
                core.mail.invalidate_template(key).await;
            } else {
                core.client.invalidate_templates().await;
            }
        }
        return Ok(row.item(key, selected, &title));
    }
    Ok(Value::Array(result))
}

#[utoipa::path(get,path="/api/v2/{secure_path}/mail/template/catalogue",tag="AdminConfig",security(("bearer_auth"=[])),responses((status=200,description="Template library")))]
async fn mail_list(State(s): State<AppState>, AdminUser(_admin): AdminUser) -> Reply {
    Ok(ApiEnvelope::success(
        run(&s, "mail", "list", Value::Null).await?,
    ))
}

#[utoipa::path(get,path="/api/v2/{secure_path}/mail/template/variant",tag="AdminConfig",security(("bearer_auth"=[])),responses((status=200,description="Template library")))]
async fn mail_get(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Reply {
    Ok(ApiEnvelope::success(
        run(&s, "mail", "get", json!(q)).await?,
    ))
}

#[utoipa::path(post,path="/api/v2/{secure_path}/mail/template/activate",tag="AdminConfig",security(("bearer_auth"=[])),request_body=Value,responses((status=200,description="Template library")))]
async fn mail_activate(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    FlexibleBody(q): FlexibleBody<Value>,
) -> Reply {
    Ok(ApiEnvelope::success(
        run(&s, "mail", "activate", json!(q)).await?,
    ))
}

#[utoipa::path(post,path="/api/v2/{secure_path}/mail/template/drop",tag="AdminConfig",security(("bearer_auth"=[])),request_body=Value,responses((status=200,description="Template library")))]
async fn mail_drop(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    FlexibleBody(q): FlexibleBody<Value>,
) -> Reply {
    Ok(ApiEnvelope::success(
        run(&s, "mail", "drop", json!(q)).await?,
    ))
}

#[utoipa::path(get,path="/api/v2/{secure_path}/subscription/template/list",tag="AdminConfig",security(("bearer_auth"=[])),responses((status=200,description="Template library")))]
async fn subscription_list(State(s): State<AppState>, AdminUser(_admin): AdminUser) -> Reply {
    Ok(ApiEnvelope::success(
        run(&s, SUB, "list", Value::Null).await?,
    ))
}

#[utoipa::path(get,path="/api/v2/{secure_path}/subscription/template/get",tag="AdminConfig",security(("bearer_auth"=[])),responses((status=200,description="Template library")))]
async fn subscription_get(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Reply {
    Ok(ApiEnvelope::success(run(&s, SUB, "get", json!(q)).await?))
}

#[utoipa::path(post,path="/api/v2/{secure_path}/subscription/template/save",tag="AdminConfig",security(("bearer_auth"=[])),request_body=Value,responses((status=200,description="Template library")))]
async fn subscription_save(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    FlexibleBody(q): FlexibleBody<Value>,
) -> Reply {
    Ok(ApiEnvelope::success(run(&s, SUB, "save", json!(q)).await?))
}

#[utoipa::path(post,path="/api/v2/{secure_path}/subscription/template/activate",tag="AdminConfig",security(("bearer_auth"=[])),request_body=Value,responses((status=200,description="Template library")))]
async fn subscription_activate(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    FlexibleBody(q): FlexibleBody<Value>,
) -> Reply {
    Ok(ApiEnvelope::success(
        run(&s, SUB, "activate", json!(q)).await?,
    ))
}

#[utoipa::path(post,path="/api/v2/{secure_path}/subscription/template/drop",tag="AdminConfig",security(("bearer_auth"=[])),request_body=Value,responses((status=200,description="Template library")))]
async fn subscription_drop(
    State(s): State<AppState>,
    AdminUser(_admin): AdminUser,
    FlexibleBody(q): FlexibleBody<Value>,
) -> Reply {
    Ok(ApiEnvelope::success(run(&s, SUB, "drop", json!(q)).await?))
}
pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(mail_list))
        .routes(routes!(mail_get))
        .routes(routes!(mail_activate))
        .routes(routes!(mail_drop))
        .routes(routes!(subscription_list))
        .routes(routes!(subscription_get))
        .routes(routes!(subscription_save))
        .routes(routes!(subscription_activate))
        .routes(routes!(subscription_drop))
}
