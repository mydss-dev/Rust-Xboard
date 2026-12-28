//! PostgreSQL regressions for the selectively backported billing fixes.
use chrono::{DateTime, Duration, Utc};
use sqlx::PgPool;
use xboard_core::{
    models::Order,
    redis_pool::RuntimeRedisCache,
    services::{
        admin::{dto::MachineHistoryQuery, pg_store::PgRedisAdminStore, store::AdminStore},
        admin_ops::{AdminOpsStore, AdminOrderOpenPolicy, PgRedisAdminOpsStore},
        device::DeviceStateService,
        node_registry::NodeRegistry,
        order::{OrderPolicyConfig, OrderSaveRequest, OrderStore, PaidOutcome, PgOrderStore},
        server::{MachineStatusReport, ServerNodeService},
    },
    settings::SettingService,
};

fn purchase(id: i64) -> OrderSaveRequest {
    OrderSaveRequest { plan_id: id, period: "month_price".into(), coupon_code: None }
}

async fn subscriber(db: &PgPool) -> anyhow::Result<PgOrderStore> {
    sqlx::raw_sql(r#"
        INSERT INTO v2_plan(name,prices,transfer_enable,renew,sell,show,speed_limit,device_limit) VALUES
        ('A','{"monthly":2000,"reset_traffic":200}',100,true,true,true,10,1),
        ('B','{"monthly":5000,"reset_traffic":500}',200,true,true,true,100,5);
        INSERT INTO v2_user(email,password,uuid,token,transfer_enable,plan_id,expired_at,speed_limit,device_limit,u,next_reset_at)
        VALUES ('a@example.test','unused',gen_random_uuid(),'a',100,1,now()+interval '29 days',10,1,100,now()+interval '20 days');
    "#).execute(db).await?;
    Ok(PgOrderStore::new(db.clone()))
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn second_distinct_payment_during_processing_is_reconciled_once(db: PgPool) -> anyhow::Result<()> {
    let store = subscriber(&db).await?;
    let now = Utc::now();
    sqlx::raw_sql(r#"
        INSERT INTO v2_payment(uuid,payment,name) VALUES('one','method','A'),('two','other','B');
        INSERT INTO v2_order(user_id,plan_id,type,period,trade_no,total_amount,status,paid_at,payment_id,callback_no)
        VALUES(1,2,3,'month_price','two-checkouts',5000,0,NULL,1,NULL);
        INSERT INTO v2_order_payment_attempt(order_id,trade_no,payment_id,payment_method,payment_uuid,total_amount,payable_amount)
        SELECT id,trade_no,2,'other','two',5000,5000 FROM v2_order;
    "#).execute(&db).await?;
    let settle = |pid, cb: &str| store.mark_paid_and_open_tx(
        "two-checkouts".into(), cb.into(), Some(5000), Some(pid), None, None,
        OrderPolicyConfig::default(), now);
    let mut gate = db.begin().await?;
    sqlx::query("SELECT id FROM v2_plan WHERE id=2 FOR UPDATE").execute(&mut *gate).await?;
    let race = async {
        while sqlx::query_scalar::<_, i16>("SELECT status FROM v2_order").fetch_one(&db).await? != Order::STATUS_PROCESSING {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        let second = settle(2, "second").await?;
        assert!(matches!(&second, PaidOutcome::LatePaymentRecorded{reason,..} if reason=="duplicate_payment_during_processing"));
        let state: (i16, i64, String, i64) = sqlx::query_as(
            "SELECT status,payment_id,callback_no,(SELECT count(*) FROM v2_payment_reconciliation) FROM v2_order"
        ).fetch_one(&db).await?;
        assert_eq!(state, (Order::STATUS_PROCESSING,1,"first".into(),1));
        gate.commit().await?;
        Ok::<_, anyhow::Error>(second)
    };
    let (first, second) = tokio::time::timeout(std::time::Duration::from_secs(15), async {
        tokio::join!(settle(1, "first"), race)
    }).await?;
    assert!(matches!(first?, PaidOutcome::Opened{..}));
    assert_eq!(settle(2,"second").await?, second?);
    assert!(matches!(settle(1,"first").await?, PaidOutcome::AlreadyProcessed{..}));
    let rows: Vec<(i64,String,i64)> = sqlx::query_as("SELECT payment_id,callback_no,paid_amount FROM v2_payment_reconciliation").fetch_all(&db).await?;
    assert_eq!(rows, vec![(2,"second".into(),5000)]);
    Ok(())
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn expired_plan_does_not_hold_capacity(db: PgPool) -> anyhow::Result<()> {
    let store = subscriber(&db).await?;
    let now = Utc::now();
    let policy = OrderPolicyConfig::default();
    sqlx::raw_sql("UPDATE v2_plan SET capacity_limit=1 WHERE id=1;
        INSERT INTO v2_user(email,password,uuid,token,transfer_enable,plan_id,expired_at)
        VALUES ('b@example.test','unused',gen_random_uuid(),'b',100,1,now()-interval '1 day')").execute(&db).await?;
    assert!(store.create_order_tx(2,purchase(1),policy.clone(),now).await.is_err());
    assert_eq!(store.create_order_tx(1,purchase(1),policy.clone(),now).await?.order_type,Order::TYPE_RENEWAL);
    sqlx::query("INSERT INTO v2_order(user_id,plan_id,type,period,trade_no,total_amount,status,paid_at)
        VALUES (2,1,1,'month_price','previous',2000,1,now())").execute(&db).await?;
    let id: i64 = sqlx::query_scalar("SELECT id FROM v2_order WHERE trade_no='previous'").fetch_one(&db).await?;
    assert!(store.open_processing_order_tx(id,policy,now).await.is_err());
    let active: i64 = sqlx::query_scalar("SELECT count(*) FROM v2_user WHERE plan_id=1 AND expired_at>now()").fetch_one(&db).await?;
    assert_eq!(active,1);
    Ok(())
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn upgrade_only_discounts_current_contiguous_paid_term(db: PgPool) -> anyhow::Result<()> {
    let store = subscriber(&db).await?;
    let now: DateTime<Utc> = "2026-03-01T00:00:00Z".parse()?;
    sqlx::raw_sql("UPDATE v2_user SET expired_at='2026-03-28 00:00:00+00', u=0;
        INSERT INTO v2_order(user_id,plan_id,type,period,trade_no,total_amount,status,paid_at,created_at) VALUES
        (1,1,1,'month_price','old',2000,3,'2025-10-01 00:00:00+00','2025-10-01 00:00:00+00'),
        (1,1,1,'month_price','new',2000,3,'2026-01-31 00:00:00+00','2026-01-30 00:00:00+00'),
        (1,1,2,'month_price','early',2000,3,'2026-02-10 00:00:00+00','2026-02-10 00:00:00+00')").execute(&db).await?;
    let policy = OrderPolicyConfig::default();
    let order = store.create_order_tx(1,purchase(2),policy.clone(),now).await?;
    assert_eq!(order.surplus_amount,Some(4000*27/56));
    assert_eq!(order.surplus_order_ids.as_deref().unwrap(), &[2,3]);
    store.mark_paid_and_open_tx(order.trade_no,"paid".into(),Some(order.total_amount),None,None,None,policy,now).await?;
    let statuses: Vec<i16> = sqlx::query_scalar("SELECT status FROM v2_order ORDER BY id").fetch_all(&db).await?;
    assert_eq!(statuses,vec![3,4,4,3]);
    Ok(())
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn renewal_uses_actual_future_start(db: PgPool) -> anyhow::Result<()> {
    let store = subscriber(&db).await?;
    let now: DateTime<Utc> = "2026-01-01T00:00:00Z".parse()?;
    let expiry = now + Duration::days(10);
    sqlx::query("UPDATE v2_user SET expired_at=$1,u=0").bind(expiry).execute(&db).await?;
    let policy = OrderPolicyConfig::default();
    let order = store.create_order_tx(1,purchase(1),policy.clone(),now).await?;
    store.mark_paid_and_open_tx(order.trade_no,"advance".into(),Some(2000),None,None,None,policy.clone(),now).await?;
    let start: DateTime<Utc> = sqlx::query_scalar("SELECT period_started_at FROM v2_order").fetch_one(&db).await?;
    assert_eq!(start,expiry);
    let upgrade = store.create_order_tx(1,purchase(2),policy,now+Duration::days(5)).await?;
    assert_eq!(upgrade.surplus_amount,Some(2000));
    Ok(())
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn stale_reset_payment_refunds_reservation_and_reconciles(db: PgPool) -> anyhow::Result<()> {
    let store = subscriber(&db).await?;
    let now = Utc::now();
    sqlx::raw_sql("UPDATE v2_user SET balance=50;
        INSERT INTO v2_payment(uuid,payment,name) VALUES('one','method','A');").execute(&db).await?;
    let order = store.create_order_tx(1,OrderSaveRequest{period:"reset_price".into(),..purchase(1)},OrderPolicyConfig::default(),now).await?;
    assert_eq!(order.total_amount,150);
    sqlx::raw_sql("UPDATE v2_order SET payment_id=1; UPDATE v2_user SET plan_id=2").execute(&db).await?;
    let settle = || store.mark_paid_and_open_tx(order.trade_no.clone(),"stale".into(),Some(150),Some(1),None,None,OrderPolicyConfig::default(),now);
    let first=settle().await?;
    assert!(matches!(&first,PaidOutcome::LatePaymentRecorded{reason,..} if reason=="reset_subscription_changed"));
    assert_eq!(settle().await?,first);
    let state:(i64,i64,i64,i16,i64) = sqlx::query_as("SELECT u.plan_id,u.balance,u.u,o.status,(SELECT count(*) FROM v2_payment_reconciliation) FROM v2_user u JOIN v2_order o ON o.user_id=u.id").fetch_one(&db).await?;
    assert_eq!(state,(2,50,100,Order::STATUS_CANCELLED,1));
    Ok(())
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn admin_reset_rebinds_entitlement_and_preserves_personal_caps(db: PgPool) -> anyhow::Result<()> {
    let store = subscriber(&db).await?;
    let now=Utc::now();
    let req = OrderSaveRequest{period:"reset_price".into(),..purchase(1)};
    let order=store.create_order_tx(1,req,OrderPolicyConfig::default(),now).await?;
    let admin=PgRedisAdminOpsStore::new(db.clone());
    admin.mark_order_processing_tx(&order.trade_no,None,true,now).await?;
    sqlx::query("UPDATE v2_user SET plan_id=2,speed_limit=42,device_limit=7").execute(&db).await?;
    let policy=AdminOrderOpenPolicy{system_reset_method:0,new_order_event_id:0,renew_order_event_id:0,change_order_event_id:0};
    assert!(admin.open_order_tx(&order.trade_no,now,policy).await.is_err());
    let preserved:(i64,i32,i32,i64)=sqlx::query_as("SELECT plan_id,speed_limit,device_limit,u FROM v2_user").fetch_one(&db).await?;
    assert_eq!(preserved,(2,42,7,100));
    sqlx::query("UPDATE v2_user SET plan_id=1,expired_at=$1").bind(now).execute(&db).await?;
    assert!(admin.open_order_tx(&order.trade_no,now,policy).await.is_err());
    sqlx::query("UPDATE v2_user SET expired_at=now()+interval '2 days'").execute(&db).await?;
    assert!(admin.open_order_tx(&order.trade_no,now,policy).await?.is_some());
    let caps:(i64,i32,i32,i64)=sqlx::query_as("SELECT plan_id,speed_limit,device_limit,u FROM v2_user").fetch_one(&db).await?;
    assert_eq!(caps,(1,42,7,0));
    Ok(())
}

#[sqlx::test(migrations = "../../migrations")]
#[ignore = "requires PostgreSQL with CREATE DATABASE"]
async fn machine_history_round_trips_legacy_and_new_cpu_units(db: PgPool) -> anyhow::Result<()> {
    sqlx::raw_sql("INSERT INTO v2_server_machine(name,token) VALUES ('host','test');
        INSERT INTO v2_server_machine_load_history(machine_id,cpu_bps,recorded_at) VALUES(1,5000,now()-interval '1 hour')").execute(&db).await?;
    let redis=RuntimeRedisCache::new(None);
    let settings=SettingService::new(db.clone(),redis.clone());
    let svc=ServerNodeService::from_pg_redis(db.clone(),redis.clone(),settings,DeviceStateService::from_pg_redis(db.clone(),redis.clone()),NodeRegistry::new());
    let history=PgRedisAdminStore::new(db.clone(),redis);
    let query=MachineHistoryQuery{machine_id:1,limit:Some(60),range_hours:None};
    assert_eq!(history.list_machine_history(&query).await?[0].cpu,0.5);
    for cpu in [0.0,0.5,1.0,42.5,100.0] {
        svc.report_machine_status(1,"test",&MachineStatusReport{cpu,..Default::default()}).await?;
        let stored:(i32,i16)=sqlx::query_as("SELECT cpu_bps,cpu_units_per_percent FROM v2_server_machine_load_history ORDER BY id DESC LIMIT 1").fetch_one(&db).await?;
        assert_eq!(stored,((cpu*100.0).round() as i32,100));
        assert_eq!(history.list_machine_history(&query).await?.last().unwrap().cpu,cpu);
    }
    Ok(())
}
