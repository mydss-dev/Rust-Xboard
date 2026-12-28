"""Audit-only end-to-end flow on the disposable Axum/PostgreSQL fixture.
No external payment or node addresses are contacted; only fixture balance is spent.
"""
import os
import time
import uuid
from urllib.parse import urlsplit
from playwright.sync_api import expect

ORIGIN = os.environ["XB_TEST_ORIGIN"]
assert ORIGIN.startswith("http://127.0.0.1:")
BUYER = "xb-e2e-buyer@example.org"
NODE = "XB e2e node"
PLAN = "XB e2e plan"
MACHINE = {"machine_id": 1, "token": "machine-test"}
ADMIN = "/api/v2/fixture/"


def response(page, path, method=None):
    return page.expect_response(lambda r: urlsplit(r.url).path == path and (method is None or r.request.method == method))


def data(r, label):
    assert r.ok, f"{label}: HTTP {r.status}"
    return r.json()["data"]


def auth(page):
    return {"Authorization": page.evaluate("sessionStorage.getItem('xboard-admin:session:v1')")}


def admin_get(admin, endpoint):
    return data(admin.request.get(ORIGIN + ADMIN + endpoint, headers=auth(admin)), endpoint)


def nodes(admin):
    return admin_get(admin, "server/manage/getNodes")


def node_row(admin, name=NODE):
    return admin.locator("tbody tr").filter(has=admin.get_by_text(name, exact=True))


def verify_node_save(admin, result, label, findings):
    """Preserve and record the genuine UI rejection; only on the synthetic
    fixture try a *diagnostic* integer conversion to isolate the root cause.
    This is not a product fallback, and the original failure remains a failure.
    """
    if result.ok:
        return True
    payload = result.request.post_data_json
    message = result.json().get("message", "")
    print("E2E BUG", label, "HTTP", result.status, "server_port type", type(payload.get("server_port")).__name__, "message", message, flush=True)
    findings.append(label + " rejected by real backend")
    if result.status != 422 or not isinstance(payload.get("server_port"), str):
        raise AssertionError(f"{label} HTTP {result.status}: {message}")
    diagnostic = {**payload, "server_port": int(payload["server_port"])}
    corrected = admin.request.post(ORIGIN+ADMIN+"server/manage/save",data=diagnostic,headers=auth(admin))
    assert corrected.ok, f"numeric diagnostic HTTP {corrected.status}: {corrected.json().get('message','')}"
    print("E2E DIAGNOSTIC",label,"changing only server_port string to integer succeeded; continuing other fixture checks",flush=True)
    admin.goto("/fixture/nodes")
    return False


def create_node(admin, findings):
    admin.goto("/fixture/nodes")
    admin.get_by_role("button", name="新增节点", exact=True).click()
    dlg = admin.get_by_role("dialog")
    for field, value in [("节点名称", NODE), ("连接地址", "audit-node.invalid"), ("连接端口", "41001"), ("服务端口", "41001"), ("流量倍率", "2")]:
        dlg.get_by_label(field, exact=False).fill(value)
    dlg.get_by_role("tab", name="路由与权限").click()
    dlg.get_by_label("关联机器", exact=True).select_option("1")
    choice = dlg.get_by_role("checkbox", name="权限组 XB browser-only group", exact=True)
    # Click the visible choice card, the accessible input is intentionally screen-reader-only.
    choice.locator("..").click()
    expect(choice).to_be_checked()
    with response(admin, ADMIN + "server/manage/save", "POST") as saved:
        dlg.get_by_role("button", name="创建节点", exact=True).click()
    if verify_node_save(admin,saved.value,"blank node create",findings):
        expect(dlg).to_be_hidden()
    record = next(n for n in nodes(admin) if n["name"] == NODE)
    assert record["enabled"] and not record["show"] and record["machine_id"] == 1
    assert float(record["rate"]) == 2 and int(record["server_port"]) == 41001
    row = node_row(admin)
    expect(row).to_have_count(1)
    with response(admin, ADMIN + "server/manage/batchUpdate", "POST") as toggled:
        row.get_by_role("switch").click()
    assert toggled.value.ok
    expect(row.get_by_role("switch")).to_be_checked()
    # Edit and reload a real field, keeping all other protocol values.
    row.get_by_role("button", name=f"节点 {NODE} 更多操作").click()
    admin.get_by_role("menuitem", name="编辑信息", exact=True).click()
    dlg = admin.get_by_role("dialog")
    dlg.get_by_label("连接地址", exact=False).fill("audit-node-edited.invalid")
    dlg.get_by_label("服务端口", exact=False).fill("41003")
    dlg.get_by_label("连接端口", exact=False).fill("41003")
    with response(admin, ADMIN + "server/manage/save", "POST") as updated:
        dlg.get_by_role("button", name="保存更改", exact=True).click()
    if verify_node_save(admin,updated.value,"node edit",findings):
        expect(dlg).to_be_hidden()
    admin.reload()
    row = node_row(admin)
    expect(row).to_contain_text("audit-node-edited.invalid")
    assert next(n for n in nodes(admin) if n["id"] == record["id"])["show"]
    # Actual authenticated machine/config endpoints, not UI-only readback.
    machine = admin.request.post(ORIGIN + "/api/v2/server/machine/nodes", data=MACHINE)
    assert machine.ok
    assert any(n["id"] == record["id"] for n in machine.json()["nodes"])
    params = {**MACHINE, "node_id": record["id"], "node_type": "vless"}
    config = admin.request.get(ORIGIN + "/api/v2/server/config", params=params)
    assert config.ok, f"node config HTTP {config.status}"
    assert int(config.json()["server_port"]) == 41003
    wrong = admin.request.get(ORIGIN + "/api/v2/server/config", params={**params, "token": "invalid-fixture-token"})
    assert wrong.status in (401, 403)
    print("E2E node: fixture persisted, edit/readback, show, machine discovery, config and wrong-token refusal checked; original UI save failures separately recorded", flush=True)
    return record["id"]


def copy_node(admin, node_id, findings, relay=False):
    admin.goto("/fixture/nodes")
    row=node_row(admin)
    expect(row).to_have_count(1)
    if relay:
        row.get_by_role("button", name=f"节点 {NODE} 更多操作").click()
        admin.get_by_role("menuitem", name="编辑信息", exact=True).click()
        dlg=admin.get_by_role("dialog")
        dlg.get_by_role("spinbutton", name="转发端口", exact=True).fill("41002")
        with response(admin, ADMIN+"server/manage/save","POST") as saved:
            dlg.get_by_role("button", name="保存更改", exact=True).click()
        if verify_node_save(admin,saved.value,"node relay-port edit",findings):
            expect(dlg).to_be_hidden()
        assert next(n for n in nodes(admin) if n["id"]==node_id)["relay_port"]==41002
    before={n["id"] for n in nodes(admin)}
    row.get_by_role("button", name=f"节点 {NODE} 更多操作").click()
    with response(admin, ADMIN+"server/manage/copy","POST") as copied:
        admin.get_by_role("menuitem", name="复制节点", exact=True).click()
    assert copied.value.ok
    # Wait for UI readback; distinguish a completed write from a frontend error.
    success=admin.get_by_text("已复制，副本未启用",exact=True)
    expect(success.or_(admin.locator(".error-box")).first).to_be_visible(timeout=10000)
    new=[n for n in nodes(admin) if n["id"] not in before]
    assert len(new)==1
    dup=new[0]
    assert not dup["enabled"] and not dup["show"]
    machine=admin.request.post(ORIGIN+"/api/v2/server/machine/nodes",data=MACHINE)
    assert machine.ok and all(n["id"]!=dup["id"] for n in machine.json()["nodes"])
    confirmed=success.count()>0
    errors=admin.locator(".error-box").all_text_contents()
    # Only delete the synthetic disabled copy from this disposable database.
    dropped=admin.request.post(ORIGIN+ADMIN+"server/manage/batchDelete",data={"ids":[dup["id"]]},headers=auth(admin))
    assert dropped.ok
    admin.reload()
    expect(node_row(admin)).to_have_count(1)
    if not confirmed:
        raise AssertionError(f"copy persisted disabled, relay_port={dup.get('relay_port')}, UI confirmation absent; error={errors}")
    print("E2E node copy:", "with relay" if relay else "normal", "disabled and excluded from machine list passed",flush=True)


def make_plan(admin):
    admin.goto("/fixture/plans")
    admin.get_by_role("button", name="新增套餐",exact=True).click()
    dlg=admin.get_by_role("dialog")
    dlg.get_by_label("套餐名称",exact=False).fill(PLAN)
    dlg.get_by_label("权限组",exact=True).select_option(label="XB browser-only group")
    dlg.get_by_label("流量配额（GiB）",exact=False).fill("2")
    dlg.get_by_role("tab",name="周期价格").click()
    dlg.get_by_label("月付（元）",exact=True).fill("12.34")
    with response(admin,ADMIN+"plan/save","POST") as saved:
        dlg.get_by_role("button",name="创建套餐",exact=True).click()
    assert saved.value.ok
    expect(dlg).to_be_hidden()
    row=admin.locator("tbody tr").filter(has=admin.get_by_text(PLAN,exact=True))
    expect(row).to_contain_text("2 GiB")
    expect(row).to_contain_text("XB browser-only group")
    record=next(p for p in admin_get(admin,"plan/fetch") if p["name"]==PLAN)
    assert record["prices"]["monthly"]==1234
    if not record["show"]:
        with response(admin,ADMIN+"plan/update","POST") as visible:
            row.get_by_role("switch").click()
        assert visible.value.ok
        expect(row.get_by_role("switch")).to_be_checked()
    if not record["sell"]:
        row.get_by_role("button",name=f"套餐 {PLAN} 更多操作").click()
        with response(admin,ADMIN+"plan/update","POST") as sell:
            admin.get_by_role("menuitem",name="开启新购",exact=True).click()
        assert sell.value.ok
    print("E2E admin plan: create, group, price, visibility and sales switch persisted",flush=True)
    return record["id"]


def checkout(browser, plan_id, node_id, admin):
    ctx=browser.new_context(base_url=ORIGIN)
    page=ctx.new_page()
    page.set_default_timeout(15000)
    try:
        page.goto("/login")
        page.locator("#email").fill(BUYER)
        page.locator("#password").fill(os.environ["XB_TEST_PASSWORD"])
        with response(page,"/api/v1/passport/auth/login","POST") as login:
            page.locator('button[type="submit"]').click()
        buyer_auth={"Authorization":data(login.value,"buyer login")["auth_data"]}
        page.wait_for_url("**/dashboard")
        def user_get(ep):
            return data(page.request.get(ORIGIN+"/api/v1/user/"+ep, headers=buyer_auth),ep)
        assert user_get("info")["balance"]==2000
        assert not user_get("getSubscribe")["plan_id"]
        # The ordinary account cannot access the admin route.
        forbidden=page.request.get(ORIGIN+ADMIN+"server/manage/getNodes",headers=buyer_auth)
        assert forbidden.status in (401,403)
        params={**MACHINE,"node_id":node_id,"node_type":"vless"}
        def available(node=node_id):
            r=page.request.get(ORIGIN+"/api/v2/server/user",params={**params,"node_id":node})
            assert r.ok
            return r.json()["users"]
        buyer_uuid=user_get("getSubscribe")["uuid"]
        if node_id is not None:
            assert all(u["uuid"]!=buyer_uuid for u in available())
        page.goto("/plans")
        card=page.locator(".plan-card").filter(has=page.get_by_role("heading",name=PLAN,exact=True))
        expect(card).to_contain_text("$12.34")
        card.get_by_role("button",name="选择此套餐",exact=True).click()
        with response(page,"/api/v1/user/order/save","POST") as created:
            page.get_by_role("dialog").get_by_role("button",name="确认并创建订单",exact=True).click()
        trade=data(created.value,"create order")
        page.wait_for_url("**/orders?trade_no="+trade)
        expect(page.get_by_text("应付金额",exact=True).locator("..")).to_contain_text("$0.00")
        with response(page,"/api/v1/user/order/checkout","POST") as paid:
            page.get_by_role("button",name="继续支付",exact=True).click()
        assert paid.value.ok and paid.value.request.post_data_json.get("method") is None
        expect(page.get_by_text("订单已完成并已开通",exact=True)).to_be_visible(timeout=20000)
        for _ in range(30):
            sub=user_get("getSubscribe")
            if sub["plan_id"]==plan_id: break
            time.sleep(.3)
        assert sub["plan_id"]==plan_id and sub["transfer_enable"]==2*1024**3
        assert user_get("info")["balance"]==766
        order=data(page.request.get(ORIGIN+"/api/v1/user/order/detail",params={"trade_no":trade},headers=buyer_auth),"paid order")
        assert order["status"]==3 and order["balance_amount"]==1234
        # No external URL is contacted; exercise the real local subscription handler.
        def subscription(agent="FixtureClient"):
            return page.request.get(ORIGIN+"/api/v1/client/subscribe",params={"token":sub["token"],"flag":"sing-box"},headers={"User-Agent":agent})
        subs=subscription()
        assert subs.ok, f"authorized subscription HTTP {subs.status}"
        assert "src.example.org" not in subs.text()
        print("E2E purchase: full balance settlement, plan/expiry and subscription passed",flush=True)
        if node_id is not None:
            assert "audit-node-edited.invalid" in subs.text()
            for _ in range(50):
                users=available()
                buyer=next((u for u in users if u["uuid"]==buyer_uuid),None)
                if buyer: break
                time.sleep(.3)
            assert buyer, "purchased user not propagated to assigned node"
            assert all(u["uuid"]!=buyer_uuid for u in available(77))
            print("E2E permissions: assigned node receives purchased user, unrelated node does not",flush=True)
            # Real node report endpoint and replay protection; no external traffic.
            batch=uuid.uuid4().hex
            for _ in range(2):
                r=page.request.post(ORIGIN+"/api/v2/server/report",params=params,data={"batch_id":batch,"traffic":{str(buyer["id"]):[1048576,2097152]}})
                assert r.ok
            after=user_get("getSubscribe")
            assert after["u"]==2097152 and after["d"]==4194304, f"2x billing or idempotency mismatch: {after['u']},{after['d']}"
            page.goto("/dashboard")
            expect(page.get_by_role("heading",name=PLAN,exact=True)).to_be_visible()
            print("E2E traffic: node reports, 2x user billing and repeated batch dedup passed",flush=True)
        else:
            print("E2E BLOCKED node permissions and traffic: node creation did not succeed",flush=True)
        # Change risk policy only on the fixture, via its real management form.
        admin.goto("/fixture/subscribe-risk")
        admin.get_by_role("tab",name="配置",exact=True).click()
        switch=admin.get_by_role("switch",name="启用 UA 黑名单",exact=True)
        expect(switch).to_be_visible()
        if not switch.is_checked(): switch.click()
        admin.get_by_label("UA 黑名单（每行一个关键词）",exact=True).fill("AuditBlockedClient")
        admin.get_by_label("命中处理",exact=True).select_option("deny")
        admin.get_by_role("button",name="保存配置",exact=True).click()
        with response(admin,ADMIN+"system/subscribe-risk/config","POST") as risk:
            admin.get_by_role("dialog").get_by_role("button",name="保存配置",exact=True).click()
        assert risk.value.ok
        expect(admin.get_by_role("button",name="保存配置",exact=True)).to_be_disabled()
        denied=subscription("AuditBlockedClient")
        assert denied.status==403, f"UA blacklist did not deny HTTP {denied.status}"
        assert subscription().ok
        print("E2E risk: admin configuration changes actual subscription refusal, good UA still allowed",flush=True)
    finally:
        ctx.close()


def exercise_business_e2e(browser, admin):
    results=[]
    node_id=None
    plan_id=None
    for label, fn in [("node create/edit",lambda:create_node(admin,results)),("plan create",lambda:make_plan(admin))]:
        try:
            result=fn()
            if label=="node create/edit":node_id=result
            else:plan_id=result
        except Exception as e:
            results.append(label)
            print("E2E FAIL",label,type(e).__name__,str(e)[:1200],flush=True)
            admin.goto("/fixture/users")
    if plan_id:
        try:checkout(browser,plan_id,node_id,admin)
        except Exception as e:
            results.append("purchase/subscription/billing/risk")
            print("E2E FAIL purchase/subscription/billing/risk",type(e).__name__,str(e)[:1200],flush=True)
    else:
        results.append("purchase/subscription/billing/risk blocked by plan create failure")
    if node_id:
        for relay in (False,True):
            try:copy_node(admin,node_id,results,relay)
            except Exception as e:
                results.append("node copy relay" if relay else "node copy")
                print("E2E FAIL copy",relay,type(e).__name__,str(e)[:1200],flush=True)
                admin.goto("/fixture/users")
    assert not results,results
