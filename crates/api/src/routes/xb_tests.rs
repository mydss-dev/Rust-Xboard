//! Run only against the disposable, empty PostgreSQL database created by parity CI.
use super::{admin::library, relay, upgrade};
use crate::state::AppState;
use serde_json::{Value, json};
use uuid::Uuid;
use xboard_core::{CoreContext, auth::NodeAuthQuery, config::EnvConfig, services::managed_routes};

#[tokio::test]
#[ignore = "requires the temporary parity database and CA"]
async fn xb_postgres_contracts() {
    let cfg = EnvConfig::from_env().unwrap();
    assert!(std::env::var("DATABASE_URL").unwrap().ends_with("/xb_test"));
    let ctx = CoreContext::bootstrap(cfg).await.unwrap();
    let db = ctx.db.clone();
    let s = AppState::from_core(ctx);
    let bundle = std::path::PathBuf::from(std::env::var("XB_BUNDLE").unwrap());
    for _ in 0..2 {
        let summary = s
            .core
            .as_ref()
            .unwrap()
            .ops_cli
            .migrate_from_v2b_dir(&bundle, false)
            .await
            .unwrap();
        assert_eq!(summary.bundle_format_version, 2);
    }
    let row:(i64,i64,i64,bool,i64)=sqlx::query_as("SELECT (SELECT balance FROM v2_user WHERE id=91),(SELECT count(*) FROM v2_server),(SELECT total_amount FROM v2_order WHERE id=90),(SELECT coupon_use_reserved FROM v2_order WHERE id=90),(SELECT active_id FROM xb_slots WHERE kind='subscription' AND slot='stash')").fetch_one(&db).await.unwrap();
    assert_eq!(row, (1500, 3, 990, true, 32));
    assert_eq!(
        sqlx::query_as::<_, (i64, i64)>(
            "SELECT u,d FROM identity_relay_user_usage WHERE node_id=88 AND user_id=91"
        )
        .fetch_one(&db)
        .await
        .unwrap(),
        (300, 600)
    );
    check_web(&s).await;
    check_listeners(&db).await;
    check_income(&db).await;
    let auth = |id: &str| NodeAuthQuery {
        machine_id: Some(1),
        token: Some("machine-test".into()),
        node_id: Some(id.into()),
        node_type: Some("vless".into()),
    };
    let src = s.auth.verify_node_v2(&auth("77"), false).await.unwrap();
    let dst = s.auth.verify_node_v2(&auth("88"), false).await.unwrap();
    let mut cfg =
        json!({"routes":[{"id":1,"action":"proxy_relay"},{"id":2,"action":"proxy_node"}]});
    managed_routes::expand(Some(&db), 77, cfg.as_object_mut().unwrap())
        .await
        .unwrap();
    // An administratively valid route remains configured even before the
    // machines report readiness. Actual exit user authorization is still empty.
    assert_eq!(cfg["routes"][0]["action"], "proxy");
    assert_eq!(cfg["routes"][0]["action_value"], "xboard-relay-88");
    assert_eq!(
        relay::run(&db, &dst, 2, Value::Null).await.unwrap()["sources"],
        json!({})
    );
    let before_ready = s
        .server_node_service()
        .unwrap()
        .build_raw_node_config(src.require_node().unwrap())
        .await
        .unwrap();
    assert_eq!(cfg["routes"][1]["action_value"], "xboard-exit-88-91");
    let csr = std::fs::read_to_string(std::env::var("XB_CSR").unwrap()).unwrap();
    let cert = relay::run(&db, &src, 1, json!({"csr":csr})).await.unwrap();
    assert_eq!(
        cert,
        relay::run(&db, &src, 1, json!({"csr":csr})).await.unwrap()
    );
    assert!(relay::run(&db, &dst, 1, json!({"csr":csr})).await.is_err());
    let profile = relay::run(&db, &dst, 0, Value::Null).await.unwrap();
    assert_eq!(profile["profile"]["peers"].as_object().unwrap().len(), 1);
    relay::readiness(&db, &src, &json!({"targets":[88]}), 180)
        .await
        .unwrap();
    relay::readiness(&db, &dst, &json!({"listener":true}), 180)
        .await
        .unwrap();
    assert_eq!(
        relay::run(&db, &dst, 2, Value::Null).await.unwrap()["sources"]["77"],
        json!([91])
    );
    let cfg = s
        .server_node_service()
        .unwrap()
        .build_raw_node_config(src.require_node().unwrap())
        .await
        .unwrap();
    assert_eq!(cfg["routes"][0]["action_value"], "xboard-relay-88");
    assert_eq!(cfg["routes"], before_ready["routes"]);
    assert_eq!(cfg["custom_outbounds"], before_ready["custom_outbounds"]);
    // Losing readiness must revoke the exit's per-source user assignment even
    // though the configured outbound remains stable.
    relay::readiness(&db, &dst, &json!({"listener":false}), 180)
        .await
        .unwrap();
    assert_eq!(
        relay::run(&db, &dst, 2, Value::Null).await.unwrap()["sources"],
        json!({})
    );
    let not_ready = s
        .server_node_service()
        .unwrap()
        .build_raw_node_config(src.require_node().unwrap())
        .await
        .unwrap();
    assert_eq!(not_ready["routes"], before_ready["routes"]);
    assert_eq!(not_ready["custom_outbounds"], before_ready["custom_outbounds"]);
    relay::readiness(&db, &dst, &json!({"listener":true}), 180)
        .await
        .unwrap();
    relay::run(
        &db,
        &dst,
        4,
        json!({"session_id":"e2406f00-d0ce-4080-92d9-080293fcd867","users":{"91":[300,600]}}),
    )
    .await
    .unwrap();
    let sid = Uuid::new_v4();
    let sample = |u, d| json!({"session_id":sid,"users":{"91":[u,d]}});
    assert!(relay::run(&db, &src, 4, sample(4, 5)).await.is_err());
    for v in [
        sample(100, 20),
        sample(100, 20),
        sample(90, 10),
        sample(130, 27),
    ] {
        relay::run(&db, &dst, 4, v).await.unwrap();
    }
    let read =
        || sqlx::query_as::<_, (i64, i64)>("SELECT u,d FROM v2_user WHERE id=91").fetch_one(&db);
    assert_eq!(read().await.unwrap(), (260, 54));
    for _ in 0..2 {
        relay::run(&db, &dst, 3, json!({"session_id":sid,"up":10,"down":11}))
            .await
            .unwrap();
    }
    assert_eq!(read().await.unwrap(), (260, 54));
    assert_eq!(
        sqlx::query_as::<_, (i64, i64)>("SELECT u,d FROM v2_server WHERE id=88")
            .fetch_one(&db)
            .await
            .unwrap(),
        (140, 38)
    );
    let job = Uuid::new_v4();
    sqlx::query("UPDATE v2_server_machine SET upgrade_status=$1 WHERE id=1").bind(json!({"id":job,"state":"pending","version":"v2.0.0","deadline":chrono::Utc::now().timestamp()+300})).execute(&db).await.unwrap();
    let claim = || upgrade::transition(&db, 1, "machine-test", upgrade::Event::Claim(job));
    let (a, b) = tokio::join!(claim(), claim());
    assert_ne!(a.unwrap()["data"]["claimed"], b.unwrap()["data"]["claimed"]);
    upgrade::transition(
        &db,
        1,
        "machine-test",
        upgrade::Event::Report(Some("v2.0.0".into()), true),
    )
    .await
    .unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, String>(
            "SELECT upgrade_status->>'state' FROM v2_server_machine WHERE id=1"
        )
        .fetch_one(&db)
        .await
        .unwrap(),
        "succeeded"
    );
    for (kind, input) in [
        (
            "subscription",
            json!({"client":"singbox","name":"fixture","content":"{\"outbounds\":[]}"}),
        ),
        (
            "mail",
            json!({"name":"verify","label":"fixture","subject":"Test","content":"{{code}}"}),
        ),
    ] {
        let mut q = input.clone();
        let saved = library::run(&s, kind, "save", q.clone()).await.unwrap();
        q["id"] = saved["id"].clone();
        q["revision"] = saved["revision"].clone();
        q["expected_active_id"] = Value::Null;
        assert_eq!(
            library::run(&s, kind, "activate", q.clone()).await.unwrap()["active"],
            true
        );
        assert!(library::run(&s, kind, "activate", q.clone()).await.is_err());
        assert!(library::run(&s, kind, "drop", q.clone()).await.is_err());
        assert!(library::run(&s, kind, "save", q.clone()).await.is_err());
        assert_eq!(
            library::run(&s, kind, "get", q).await.unwrap()["content"],
            input["content"]
        );
    }
}

async fn check_listeners(db: &sqlx::PgPool) {
    use xboard_core::{
        redis_pool::RuntimeRedisCache,
        services::admin::{pg_store::PgRedisAdminStore, store::AdminStore},
    };
    let store = PgRedisAdminStore::new(db.clone(), RuntimeRedisCache::disabled());
    store.copy_server(77).await.unwrap();
    let draft: i64 =
        sqlx::query_scalar("SELECT id FROM v2_server WHERE NOT enabled AND name='src'")
            .fetch_one(db)
            .await
            .unwrap();
    assert!(
        store
            .quick_update_server(draft, None, None, Some(true))
            .await
            .is_err()
    );
    sqlx::query(
        "UPDATE v2_server SET protocol_settings='{\"network\":\"mkcp\"}',enabled=true WHERE id=$1",
    )
    .bind(draft)
    .execute(db)
    .await
    .unwrap();
    for statement in [
        "UPDATE v2_server SET protocol_settings='{}' WHERE id=$1",
        "UPDATE v2_server SET server_port=0 WHERE id=$1",
        "UPDATE v2_server SET relay_port=443 WHERE id=$1",
        "UPDATE v2_server SET relay_port=8765 WHERE id=$1",
        "UPDATE v2_server SET port='6000-6200',relay_port=6010 WHERE id=$1",
    ] {
        assert!(
            sqlx::query(statement)
                .bind(draft)
                .execute(db)
                .await
                .is_err(),
            "{statement}"
        );
    }
    sqlx::query(
        "UPDATE v2_server SET enabled=false,protocol_settings='{}',server_port=9090 WHERE id=$1",
    )
    .bind(draft)
    .execute(db)
    .await
    .unwrap();
    store.copy_server(draft).await.unwrap();
    let other: i64 =
        sqlx::query_scalar("SELECT id FROM v2_server WHERE id<>$1 AND NOT enabled AND name='src'")
            .bind(draft)
            .fetch_one(db)
            .await
            .unwrap();
    assert!(
        store
            .batch_update_servers(&[draft, other], None, Some(true), None)
            .await
            .is_err()
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM v2_server WHERE server_port=9090 AND enabled"
        )
        .fetch_one(db)
        .await
        .unwrap(),
        0
    );
    let (a, b) = tokio::join!(
        store.quick_update_server(draft, None, None, Some(true)),
        store.quick_update_server(other, None, None, Some(true))
    );
    assert_ne!(a.is_ok(), b.is_ok());
    sqlx::query("DELETE FROM v2_server WHERE id IN ($1,$2)")
        .bind(draft)
        .bind(other)
        .execute(db)
        .await
        .unwrap();
}
async fn check_income(db: &sqlx::PgPool) {
    use chrono::{Duration, TimeZone, Utc};
    use xboard_core::services::statistical::{PgStatisticalStore, StatisticalStore};
    let start = Utc.with_ymd_and_hms(2026, 11, 30, 16, 0, 0).unwrap();
    for (name, paid, status) in [
        ("before", Some(start - Duration::seconds(1)), 3i16),
        ("after", Some(start), 3),
        ("missing", None, 3),
        ("cancel", Some(start), 2),
    ] {
        sqlx::query("INSERT INTO v2_order(user_id,plan_id,type,period,trade_no,total_amount,status,created_at,paid_at) VALUES(91,9,1,'monthly',$1,510,$2,$3,$4)").bind(name).bind(status).bind(start).bind(paid).execute(db).await.unwrap();
    }
    let store = PgStatisticalStore::new(db.clone());
    let now = start + Duration::hours(1);
    let agg = store.aggregate_daily_stat(start, now).await.unwrap();
    let dashboard = store.load_dashboard_snapshot(now).await.unwrap();
    assert_eq!((agg.paid_count, agg.paid_total), (1, 510));
    assert_eq!(
        (
            dashboard.today_income,
            dashboard.current_month_income,
            dashboard.last_month_income
        ),
        (510, 510, 510)
    );
}

async fn check_web(s: &AppState) {
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use tower::ServiceExt;
    let c = s.core.as_ref().unwrap();
    c.settings
        .set("secure_path", json!("fixture"))
        .await
        .unwrap();
    c.settings
        .set("subscribe_url", json!("https://sub.example.org"))
        .await
        .unwrap();
    // Payment channel creation requires a configured site URL. Use only the fixture host.
    c.settings.set("app_url", json!("https://fixture.example.org")).await.unwrap();
    // Explicit fixture switches: cover registration without a mail code and
    // real image upload, not production configuration.
    for (key, value) in [
        ("email_verify", false),
        ("invite_force", false),
        ("captcha_enable", false),
        ("admin_captcha_enable", false),
        ("stop_register", false),
        ("admin_two_factor_enabled", false),
        ("ticket_image_upload_enable", true),
    ] {
        c.settings.set(key, json!(value)).await.unwrap();
    }
    let password = Uuid::new_v4().to_string();
    let hash = xboard_core::crypto::password::hash_password_argon2_async(&password)
        .await
        .unwrap();
    sqlx::query("UPDATE v2_user SET password=$1,is_admin=true WHERE id=91")
        .bind(&hash)
        .execute(&c.db)
        .await
        .unwrap();
    let app = crate::build_router(s.clone());
    let mut auth = String::new();
    for path in [
        "/api/v1/passport/auth/login",
        "/api/v1/user/info",
        "/api/v1/user/getActiveSession",
        "/api/v1/user/getSubscribe",
        "/api/v1/user/order/fetch",
        "/api/v1/user/plan/fetch",
        "/api/v2/passport/auth/login",
        "/api/v2/user/info",
        "/api/v2/fixture/server/group/fetch",
        "/api/v2/fixture/user/fetch",
        "/api/v2/fixture/order/fetch",
    ] {
        let login = path.ends_with("/login");
        let paged = path.starts_with("/api/v2/fixture/") && !path.contains("/group/");
        let mut req = Request::builder()
            .uri(path)
            .header("Host", "fixture.example.org");
        if !login {
            req = req.header("Authorization", &auth);
        }
        let req = if login || paged {
            let payload = if login {
                json!({"email":"xb@example.org","password":password})
            } else {
                json!({"current":1,"page_size":10})
            };
            req.method("POST")
                .header("Content-Type", "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap()
        } else {
            req.body(Body::empty()).unwrap()
        };
        let resp = app.clone().oneshot(req).await.unwrap();
        assert!(resp.status().is_success(), "{path}: {}", resp.status());
        let bytes = to_bytes(resp.into_body(), 1024 * 1024).await.unwrap();
        let mut result: Value = serde_json::from_slice(&bytes).unwrap();
        if login {
            auth = result["data"]["auth_data"].as_str().unwrap().to_owned();
            assert!(auth.starts_with("Bearer "));
            result["data"]["auth_data"] = json!("Bearer fixture");
            result["data"]["token"] = json!("fixture-token");
        } else if paged {
            assert_eq!(result["data"]["total"], 1, "{path}");
            assert_eq!(result["data"]["data"].as_array().unwrap().len(), 1);
        } else if path.ends_with("/info") {
            assert_eq!(result["data"]["email"], "xb@example.org");
        } else if path.ends_with("getActiveSession") {
            let rows = result["data"].as_array().unwrap();
            assert_eq!(rows.iter().filter(|r| r["is_current"] == true).count(), 1);
            assert!(rows.iter().all(|r| r["created_at"].is_i64()));
        } else if path.ends_with("getSubscribe") {
            assert!(
                result["data"]["subscribe_url"]
                    .as_str()
                    .unwrap()
                    .starts_with("https://sub.example.org/")
            );
        } else {
            assert!(!result["data"].as_array().unwrap().is_empty(), "{path}");
        }
    }

    if std::env::var("XB_BROWSER").as_deref() == Ok("1") {
        // Synthetic cancelled order and reconciliation entries. The browser
        // marks these records only; there is no payment provider or refund call.
        let payment_id: i64 = sqlx::query_scalar("INSERT INTO v2_payment(uuid,payment,name,enable,handling_fee_fixed,handling_fee_percent_bps) VALUES($1,'EPay','Fixture fee quote only',true,100,250) RETURNING id")
            .bind(Uuid::new_v4().to_string()).fetch_one(&c.db).await.unwrap();
        let order_id: i64 = sqlx::query_scalar("INSERT INTO v2_order(user_id,plan_id,type,period,trade_no,total_amount,status,handling_amount,discount_amount,balance_amount,surplus_amount,surplus_credit) VALUES(91,9,3,'monthly','xb-reconciliation-fixture',1234,2,150,200,100,300,20) RETURNING id")
            .fetch_one(&c.db).await.unwrap();
        for callback in ["xb-fixture-confirm", "xb-fixture-refund"] {
            sqlx::query("INSERT INTO v2_payment_reconciliation(order_id,trade_no,user_id,payment_id,callback_no,paid_amount,order_status,reason) VALUES($1,'xb-reconciliation-fixture',91,$2,$3,1234,2,'late_payment_after_cancel')")
                .bind(order_id).bind(payment_id).bind(callback).execute(&c.db).await.unwrap();
        }
        // Second batch: isolated plans, users, gift and one-use mail/quick-login tokens.
        // Store ephemeral vouchers in PostgreSQL (not optional Redis cache).
        for (key, value) in [
            ("currency", json!("USD")),
            ("currency_symbol", json!("$")),
            ("login_with_mail_link_enable", json!(true)),
            ("login_popup_notice_id", json!(0)),
        ] {
            c.settings.set(key, value).await.unwrap();
        }
        // Redis acceptance exercises the PostgreSQL-only fallback, never a real Redis instance.
        assert!(c.config.redis_url.is_none() && c.config.redis_nodes.is_empty());
        c.settings.set("redis_cache_enable", json!(true)).await.unwrap();
        c.settings.set("redis_cluster_enable", json!(false)).await.unwrap();
        // Synthetic older logs exercise real pagination/filtering and previewed cleanup.
        sqlx::query("INSERT INTO v2_user_login_log(email,ip,user_agent,success,failure_reason,created_at) SELECT 'xb-log-fixture-'||g||'@example.org','198.51.100.10','Fixture UA',false,'fixture login failure',NOW()-INTERVAL '8 days' FROM generate_series(1,11) g")
            .execute(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_job_run_log(queue,job_name,success,error,attempts,duration_ms,started_at,finished_at,created_at) SELECT 'fixture-log-queue','xb-log-fixture-'||g,false,'fixture job failure',1,42,NOW()-INTERVAL '8 days',NOW()-INTERVAL '8 days',NOW()-INTERVAL '8 days' FROM generate_series(1,11) g")
            .execute(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_mail_log(email,subject,template_name,error,created_at,updated_at) SELECT 'xb-log-fixture-'||g||'@example.org','fixture mail subject','verify','fixture mail failure',NOW()-INTERVAL '8 days',NOW()-INTERVAL '8 days' FROM generate_series(1,11) g")
            .execute(&c.db).await.unwrap();
        // Recent successful records must survive the seven-day cleanup.
        sqlx::query("INSERT INTO v2_user_login_log(email,ip,user_agent,success,created_at) VALUES('xb-log-fixture-recent@example.org','198.51.100.10','Fixture UA',true,NOW())")
            .execute(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_job_run_log(queue,job_name,success,attempts,duration_ms,started_at,finished_at,created_at) VALUES('fixture-log-queue','xb-log-fixture-recent',true,1,42,NOW(),NOW(),NOW())")
            .execute(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_mail_log(email,subject,template_name,created_at,updated_at) VALUES('xb-log-fixture-recent@example.org','fixture mail subject','verify',NOW(),NOW())")
            .execute(&c.db).await.unwrap();
        // An old synthetic Telegram report is safe to preview and clean, without sending any notification.
        sqlx::query("INSERT INTO v2_plugin_telegram_suite_report(period_type,period_key,content,created_at) VALUES('day','1970-01-02','XB fixture archived report',1)")
            .execute(&c.db).await.unwrap();
        // Browser-only users must not inherit the imported relay's permission group.
        // Keep all existing mTLS identity assertions intact.
        let group_id: i64 = sqlx::query_scalar("INSERT INTO v2_server_group(name) VALUES('XB browser-only group') RETURNING id")
            .fetch_one(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_user(email,password,uuid,token,balance) VALUES('xb-e2e-buyer@example.org',$1,$2,$3,2000)")
            .bind(&hash).bind(Uuid::new_v4()).bind(Uuid::new_v4().simple().to_string()).execute(&c.db).await.unwrap();
        let hidden_plan: i64 = sqlx::query_scalar("INSERT INTO v2_plan(group_id,name,transfer_enable,prices,show,sell,renew,capacity_limit) VALUES($1,'XB hidden fixture',10737418240,$2,false,false,false,0) RETURNING id")
            .bind(group_id).bind(json!({"reset_traffic":500})).fetch_one(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_plan(group_id,name,transfer_enable,prices,show,sell,renew) VALUES($1,'XB mixed fixture',10737418240,$2,true,true,true)")
            .bind(group_id).bind(json!({"monthly":1000,"onetime":2000})).execute(&c.db).await.unwrap();
        let inviter: i64 = sqlx::query_scalar("INSERT INTO v2_user(email,password,uuid,token) VALUES('xb-money-inviter@example.org',$1,$2,$3) RETURNING id")
            .bind(&hash).bind(Uuid::new_v4()).bind(Uuid::new_v4().simple().to_string()).fetch_one(&c.db).await.unwrap();
        // Subscription guard/risk records belong to the browser-only inviter.
        sqlx::query("INSERT INTO v2_subscribe_log(user_id,ip,client,success,created_at) VALUES($1,'192.0.2.1','fixture',true,NOW()),($1,'192.0.2.2','fixture',true,NOW())")
            .bind(inviter).execute(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_subscription_risk_events(user_id,ip,decision,reason,response_status,created_at) VALUES($1,'192.0.2.1','deny','ip_limit',429,EXTRACT(EPOCH FROM NOW())::bigint)")
            .bind(inviter).execute(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_subscription_risk_burns(user_id,token_hash,first_success_at,expires_at) VALUES($1,repeat('a',64),EXTRACT(EPOCH FROM NOW())::bigint,EXTRACT(EPOCH FROM NOW())::bigint+3600)")
            .bind(inviter).execute(&c.db).await.unwrap();
        check_subscribe_risk_search(&c.db, inviter).await;
        let mut active_id = 0;
        for (address, active) in [("xb-money-active@example.org", true), ("xb-money-expired@example.org", false)] {
            let uid: i64 = sqlx::query_scalar("INSERT INTO v2_user(email,password,uuid,token,plan_id,group_id,transfer_enable,u,expired_at,invite_user_id) VALUES($1,$2,$3,$4,$5,$6,10737418240,10737418240,CASE WHEN $7 THEN NOW()+INTERVAL '30 days' ELSE NOW()-INTERVAL '1 day' END,$8) RETURNING id")
                .bind(address).bind(&hash).bind(Uuid::new_v4()).bind(Uuid::new_v4().simple().to_string()).bind(hidden_plan).bind(group_id).bind(active).bind(inviter).fetch_one(&c.db).await.unwrap();
            if active { active_id = uid; }
        }
        assert!(active_id > 0);
        let now = chrono::Utc::now().timestamp();
        let gift_template: i64 = sqlx::query_scalar("INSERT INTO v2_gift_card_template(name,type,admin_id,rewards,special_config) VALUES('XB money gift fixture',1,91,$1,$2) RETURNING id")
            .bind(json!({"balance":1000,"transfer_enable":2.0,"invite_reward_rate":0.2}))
            .bind(json!({"festival_bonus":1.5,"start_time":now-3600,"end_time":now+3600})).fetch_one(&c.db).await.unwrap();
        sqlx::query("INSERT INTO v2_gift_card_code(template_id,code,expires_at,max_usage) VALUES($1,'XB-MONEY-GIFT-01',NOW()+INTERVAL '1 day',1)")
            .bind(gift_template).execute(&c.db).await.unwrap();
        let ordinary_mail_token = Uuid::new_v4().simple().to_string();
        let admin_mail_token = Uuid::new_v4().simple().to_string();
        for (token, uid) in [(&ordinary_mail_token, active_id), (&admin_mail_token, 91)] {
            sqlx::query("INSERT INTO v2_ephemeral_kv(key,value,expires_at) VALUES($1,$2,NOW()+INTERVAL '20 minutes')")
                .bind(xboard_core::services::cache_keys::temp_token(token)).bind(uid.to_string()).execute(&c.db).await.unwrap();
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            axum::serve(
                listener,
                app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
            )
            .await
            .unwrap();
        });
        let status = tokio::task::spawn_blocking(move || {
            std::process::Command::new("python3")
                .arg(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../frontend/smoke.py"
                ))
                .env("XB_TEST_ORIGIN", origin)
                .env("XB_TEST_PASSWORD", password)
                .env("XB_TEST_ORDINARY_MAIL_TOKEN", ordinary_mail_token)
                .env("XB_TEST_ADMIN_MAIL_TOKEN", admin_mail_token)
                .env("XB_TEST_ORDINARY_EMAIL", "xb-money-active@example.org")
                .env("XB_TEST_GUARD_USER_ID", inviter.to_string())
                .status()
                .unwrap()
        })
        .await
        .unwrap();
        server.abort();
        assert!(status.success(), "browser flow failed");
        let rows: Vec<(String, String)> = sqlx::query_as("SELECT callback_no,status FROM v2_payment_reconciliation WHERE order_id=$1 ORDER BY callback_no")
            .bind(order_id).fetch_all(&c.db).await.unwrap();
        assert_eq!(rows, vec![("xb-fixture-confirm".to_owned(), "confirmed".to_owned()), ("xb-fixture-refund".to_owned(), "refunded".to_owned())]);
        assert_eq!(sqlx::query_scalar::<_, i16>("SELECT status FROM v2_order WHERE id=$1").bind(order_id).fetch_one(&c.db).await.unwrap(), 2);
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT balance FROM v2_user WHERE id=91").fetch_one(&c.db).await.unwrap(), 1500);
        assert_eq!(c.settings.get_string("email_password", "").await.unwrap(), "fixture-smtp-password");
        let channel: (String, bool) = sqlx::query_as("SELECT config->>'key',enable FROM v2_payment WHERE name='XB fixture masked channel'").fetch_one(&c.db).await.unwrap();
        assert_eq!(channel, ("fixture-payment-key-v2".to_owned(), false));
    }
}


// Real PostgreSQL regression: the count query must use the same user join as
// the page query, including the email branch of keyword filters.
async fn check_subscribe_risk_search(db: &sqlx::PgPool, inviter: i64) {
    use xboard_core::{
        redis_pool::RuntimeRedisCache,
        services::admin::{
            dto::{SubscribeRiskBurnQuery, SubscribeRiskEventQuery},
            pg_store::PgRedisAdminStore,
            store::AdminStore,
        },
    };
    let store = PgRedisAdminStore::new(db.clone(), RuntimeRedisCache::disabled());
    let email = "xb-money-inviter@example.org";
    let missing = "does-not-match-any-fixture@example.invalid";

    // Case-insensitive email and IP matches return the same count and page rows;
    // unmatched and literal LIKE metacharacters must not accidentally match.
    for (keyword, expected) in [
        (Some(email), 1),
        (Some("XB-MONEY-INVITER"), 1),
        (Some("192.0.2.1"), 1),
        (Some(missing), 0),
        (Some("%"), 0),
        (None, 1),
    ] {
        let query = SubscribeRiskEventQuery {
            user_id: Some(inviter),
            keyword: keyword.map(str::to_owned),
            decision: Some("deny".into()),
            reason: Some("ip_limit".into()),
            page_size: Some(1),
            ..Default::default()
        };
        let (rows, total) = store.query_subscribe_risk_events(&query).await.unwrap();
        assert_eq!(total, expected, "risk event count for {keyword:?}");
        assert_eq!(rows.len() as i64, total, "risk event page count");
        if let Some(row) = rows.first() {
            assert_eq!(row.user_id, inviter);
            assert_eq!(row.email.as_deref(), Some(email));
            assert_eq!(row.ip.as_deref(), Some("192.0.2.1"));
        }
        let (second_page, total_again) = store
            .query_subscribe_risk_events(&SubscribeRiskEventQuery {
                current: Some(2),
                ..query
            })
            .await
            .unwrap();
        assert_eq!(total_again, expected);
        assert!(second_page.is_empty());
    }

    for (keyword, expected) in [
        (Some(email), 1),
        (Some("XB-MONEY-INVITER"), 1),
        (Some(missing), 0),
        (Some("%"), 0),
        (None, 1),
    ] {
        let query = SubscribeRiskBurnQuery {
            user_id: Some(inviter),
            keyword: keyword.map(str::to_owned),
            status: Some("pending".into()),
            page_size: Some(1),
            ..Default::default()
        };
        let (rows, total) = store.query_subscribe_risk_burns(&query).await.unwrap();
        assert_eq!(total, expected, "risk burn count for {keyword:?}");
        assert_eq!(rows.len() as i64, total, "risk burn page count");
        if let Some(row) = rows.first() {
            assert_eq!(row.user_id, inviter);
            assert_eq!(row.email.as_deref(), Some(email));
            assert_eq!(row.status, "pending");
        }
        let (second_page, total_again) = store
            .query_subscribe_risk_burns(&SubscribeRiskBurnQuery {
                current: Some(2),
                ..query
            })
            .await
            .unwrap();
        assert_eq!(total_again, expected);
        assert!(second_page.is_empty());
    }
    println!("PostgreSQL subscription risk searches: email / IP / user ID / literal patterns / pagination passed");
}
