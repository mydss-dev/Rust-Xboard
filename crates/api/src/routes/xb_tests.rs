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
    sqlx::raw_sql(r#"
 INSERT INTO v2_server_group(id,name) VALUES(7,'test');
 INSERT INTO v2_user(id,email,password,uuid,token,group_id,transfer_enable) VALUES(91,'xb@invalid.test','disabled',gen_random_uuid(),'fixture-token',7,100000);
 INSERT INTO v2_server_machine(id,name,token,upgrade_capable) VALUES(1,'test','machine-test',true);
 INSERT INTO v2_server(id,name,type,host,port,server_port,machine_id,group_ids,route_ids,relay_port,rate_bps)
 VALUES(77,'src','vless','src.example.org','443',443,1,'[7]','[1,2]',NULL,10000),
 (88,'exit','vless','exit.example.org','8443',8443,1,'[7]','[]',8765,20000);
 INSERT INTO v2_server_route(id,remarks,match,action,exit_node_id,exit_user_id) VALUES
 (1,'test','["example.org"]','proxy_relay',88,NULL),
 (2,'test','["example.net"]','proxy_node',88,91);
 "#).execute(&db).await.unwrap();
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
    assert_eq!(cfg["routes"][0]["action"], "block");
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
