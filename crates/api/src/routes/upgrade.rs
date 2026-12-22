use crate::state::AppState;
use chrono::Utc;
use semver::Version;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;
use xboard_core::error::{AppError as E, AppResult};
pub fn db(s: &AppState) -> AppResult<&PgPool> {
    Ok(&s
        .core
        .as_ref()
        .ok_or_else(|| E::business(503, 503, "数据库未就绪"))?
        .db)
}
fn stable(raw: &str) -> AppResult<Version> {
    let v = Version::parse(raw.strip_prefix('v').unwrap_or(""))
        .map_err(|_| E::validation("版本格式错误"))?;
    if !v.pre.is_empty()
        || !v.build.is_empty()
        || [v.major, v.minor, v.patch].iter().any(|n| *n > 999999)
    {
        return Err(E::validation("需要正式版"));
    }
    Ok(v)
}
pub async fn latest() -> AppResult<String> {
    let fail = || E::business(502, 502, "正式版或升级包不可用");
    let res = reqwest::Client::builder()
        .user_agent("XBoard-Machine-Updates")
        .timeout(std::time::Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| fail())?
        .get("https://api.github.com/repos/mydss-dev/Xboard-Node/releases/latest")
        .send()
        .await
        .map_err(|_| fail())?;
    if !res.status().is_success() {
        return Err(fail());
    }
    let v: Value = res.json().await.map_err(|_| fail())?;
    let tag = v["tag_name"].as_str().ok_or_else(fail)?;
    stable(tag)?;
    if v["draft"] != false || v["prerelease"] != false {
        return Err(fail());
    }
    for arch in ["amd64", "arm64"] {
        for bin in ["xboard-node", "xbctl"] {
            for suffix in ["", ".sha256"] {
                let file = format!("{bin}-linux-{arch}{suffix}");
                let url = format!(
                    "https://github.com/mydss-dev/Xboard-Node/releases/download/{tag}/{file}"
                );
                if !v["assets"].as_array().is_some_and(|list| {
                    list.iter().any(|a| {
                        a["name"] == file
                            && a["state"] == "uploaded"
                            && a["size"].as_u64().unwrap_or(0) > 0
                            && a["browser_download_url"] == url
                    })
                }) {
                    return Err(fail());
                }
            }
        }
    }
    Ok(tag.to_string())
}
fn current(mut job: Value, now: i64) -> Value {
    if matches!(job["state"].as_str(), Some("pending" | "running"))
        && job["deadline"].as_i64().unwrap_or(0) <= now
    {
        job["state"] = json!("failed")
    }
    job
}
pub fn visible(job: Value) -> Value {
    let j = current(job, Utc::now().timestamp());
    if j.is_null() {
        return j;
    }
    json!({"id":j["id"],"version":j["version"],"state":j["state"]})
}
pub async fn queue(s: &AppState, id: i64, expected: &str) -> AppResult<Value> {
    let ver = latest().await?;
    if ver != expected {
        return Err(E::business(409, 409, "正式版本已变更"));
    }
    let window = s
        .core
        .as_ref()
        .ok_or_else(|| E::validation("服务未就绪"))?
        .settings
        .get_i64("server_push_interval", 60)
        .await?
        .saturating_mul(3)
        .max(180);
    let mut tx = db(s)?.begin().await?;
    let (observed,status):(String,Option<Value>)=sqlx::query_as("SELECT agent_version,upgrade_status FROM v2_server_machine WHERE id=$1 AND is_active AND upgrade_capable AND agent_version IS NOT NULL AND last_seen_at > now()-$2*interval '1 second' FOR UPDATE").bind(id).bind(window as f64).fetch_optional(&mut *tx).await?.ok_or_else(||E::business(409,409,"主机离线或不支持升级"))?;
    let now = Utc::now().timestamp();
    let prev = current(status.unwrap_or_default(), now);
    if matches!(prev["state"].as_str(), Some("pending" | "running")) {
        return Err(E::business(409, 409, "已有升级任务"));
    }
    let mut raw = observed.trim_start_matches('v').to_string();
    if raw.matches('.').count() == 1 && !raw.contains('-') {
        raw.push_str(".0");
    }
    let old = Version::parse(&raw).map_err(|_| E::validation("无法确认原版本"))?;
    if old.cmp_precedence(&stable(&ver)?).is_ge() {
        return Err(E::business(409, 409, "无需升级"));
    }
    let job = json!({"id":Uuid::new_v4(),"version":ver,"state":"pending","deadline":now+300});
    sqlx::query("UPDATE v2_server_machine SET upgrade_status=$2 WHERE id=$1")
        .bind(id)
        .bind(&job)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(visible(job))
}
pub enum Event {
    Report(Option<String>, bool),
    Claim(Uuid),
    Fail(Uuid),
}
pub async fn transition(pool: &PgPool, id: i64, token: &str, event: Event) -> AppResult<Value> {
    let mut tx = pool.begin().await?;
    let (prior,cap):(Option<Value>,bool)=sqlx::query_as("SELECT upgrade_status,upgrade_capable FROM v2_server_machine WHERE id=$1 AND token=$2 AND is_active FOR UPDATE").bind(id).bind(token).fetch_optional(&mut *tx).await?.ok_or_else(||E::Forbidden("主机授权无效".into()))?;
    let now = Utc::now().timestamp();
    let mut job = current(prior.unwrap_or_default(), now);
    let mut result = json!({"data":true});
    match event {
        Event::Report(version, capable) => {
            if let Some(v) = &version
                && (v.len() > 48
                    || v.is_empty()
                    || !v
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b".+-".contains(&c)))
            {
                return Err(E::validation("版本格式错误"));
            }
            let allowed = capable && version.is_some();
            if job["state"] == "running" && job["version"] == json!(version) {
                job["state"] = json!("succeeded")
            }
            if allowed && job["state"] == "pending" {
                result["upgrade"] = json!({"id":job["id"],"version":job["version"]});
            }
            sqlx::query(
                "UPDATE v2_server_machine SET agent_version=$2,upgrade_capable=$3 WHERE id=$1",
            )
            .bind(id)
            .bind(version)
            .bind(allowed)
            .execute(&mut *tx)
            .await?;
        }
        Event::Claim(uid) => {
            let ok = cap && job["id"] == uid.to_string() && job["state"] == "pending";
            if ok {
                job["state"] = json!("running");
                job["deadline"] = json!(now + 900)
            }
            result = json!({"data":{"claimed":ok}});
        }
        Event::Fail(uid) => {
            let ok = job["id"] == uid.to_string() && job["state"] == "running";
            if ok {
                job["state"] = json!("failed")
            }
            result = json!({"data":{"updated":ok}});
        }
    }
    if !job.is_null() {
        sqlx::query("UPDATE v2_server_machine SET upgrade_status=$2 WHERE id=$1")
            .bind(id)
            .bind(job)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stable_and_expiry() {
        assert!(stable("v1.2.3").is_ok());
        for bad in ["v01.2.3", "v1.2.3-dev", "v1.2.3+1", "v1.2", "1.2.3"] {
            assert!(stable(bad).is_err())
        }
        assert_eq!(
            current(json!({"deadline":100,"state":"running"}), 100)["state"],
            "failed"
        );
    }
}
