"""Regression of supported machine-bound protocol UI/API paths on disposable PostgreSQL."""
import os
import re
import time
from playwright.sync_api import expect, TimeoutError as PlaywrightTimeout
from smoke_business_e2e import ADMIN, ORIGIN, MACHINE, BUYER, auth, nodes, response, data, verify_node_save

# 12 supported machine-bound cases. TUIC 4 rejection is tested separately in smoke_business_e2e.
CASES = [
    ("shadowsocks", "Shadowsocks", None),
    ("vless", "VLess", None),
    ("vmess", "VMess", None),
    ("trojan", "Trojan", None),
    ("hysteria", "Hysteria", 1),
    ("hysteria", "Hysteria", 2),
    ("tuic", "TUIC", 5),
    ("anytls", "AnyTLS", None),
    ("socks", "SOCKS", None),
    ("http", "HTTP", None),
    ("naive", "Naive", None),
    ("mieru", "Mieru", None),
]


def switch(dlg, label):
    dlg.get_by_role("switch", name=label, exact=True).click()


def select(dlg, label, val):
    dlg.get_by_label(label, exact=True).select_option(str(val))


def record(admin, name):
    matches = [x for x in nodes(admin) if x["name"] == name]
    assert len(matches) == 1, f"expected one {name}, got {len(matches)}"
    return matches[0]


def row(admin, name):
    return admin.locator("tbody tr").filter(has=admin.get_by_text(name, exact=True))


def save(admin, dlg, port, label, creating):
    with response(admin, ADMIN+"server/manage/save", "POST") as saved:
        dlg.get_by_role("button", name="创建节点" if creating else "保存更改", exact=True).click()
    verify_node_save(saved.value, port, label)
    expect(dlg).to_be_hidden()


def open_create(admin, proto, display, name, host, port, public):
    admin.goto("/fixture/nodes")
    admin.get_by_role("button", name="新增节点", exact=True).click()
    dlg = admin.get_by_role("dialog")
    if proto != "vless":
        dlg.get_by_label("协议类型", exact=False).click()
        admin.get_by_role("option", name=display, exact=True).click()
    for label, value in [("节点名称", name), ("连接地址", host), ("连接端口", public), ("服务端口", str(port))]:
        dlg.get_by_label(label, exact=False).fill(value)
    dlg.get_by_role("tab", name="路由与权限").click()
    dlg.get_by_label("关联机器", exact=True).select_option("1")
    box = dlg.get_by_role("checkbox", name="权限组 XB browser-only group", exact=True)
    box.locator("..").click()
    expect(box).to_be_checked()
    dlg.get_by_role("tab", name="协议配置").click()
    return dlg


def edit_protocol(dlg, proto, ver):
    # Change a real protocol setting through the visible form, not by overwriting DB JSON.
    if proto == "shadowsocks":
        dlg.get_by_label("加密方式", exact=False).select_option("aes-256-gcm")
    elif proto == "vless":
        select(dlg, "安全层", 2)
        dlg.get_by_label("伪装域名", exact=True).fill("reality.fixture.invalid")
    elif proto == "vmess":
        select(dlg, "传输协议", "ws")
        dlg.locator("summary").filter(has_text="传输配置").click()
        dlg.get_by_role("button", name="使用 WebSocket 模板").click()
    elif proto == "trojan":
        dlg.get_by_label("TLS SNI", exact=True).fill("trojan.fixture.invalid")
    elif proto == "hysteria":
        dlg.get_by_label("上行带宽（Mbps）", exact=True).fill("100")
        dlg.get_by_label("下行带宽（Mbps）", exact=True).fill("200")
        switch(dlg, "开启混淆")
        dlg.get_by_label("混淆密码", exact=True).fill("test-only-obfs")
    elif proto == "tuic":
        select(dlg, "拥塞控制", "cubic")
        select(dlg, "UDP 中继方式", "quic")
        dlg.get_by_label("TLS SNI", exact=True).fill("tuic.fixture.invalid")
    elif proto == "anytls":
        dlg.get_by_label("TLS SNI", exact=True).fill("anytls.fixture.invalid")
        dlg.get_by_role("button", name="使用默认方案", exact=True).click()
    elif proto in ("http", "naive"):
        select(dlg, "安全层", 1)
        dlg.get_by_label("TLS SNI", exact=True).fill(f"{proto}.fixture.invalid")
    elif proto == "mieru":
        select(dlg, "传输方式", "UDP")
    # SOCKS has no protocol config controls by design, only edit the basic service port.


def check_downlink(admin, n, proto, port, ver, edited, buyer_uuid):
    machine = admin.request.post(ORIGIN+"/api/v2/server/machine/nodes", data=MACHINE)
    assert machine.ok and any(x["id"] == n["id"] for x in machine.json()["nodes"]), "missing machine assignment"
    config = admin.request.get(ORIGIN+"/api/v2/server/config", params={**MACHINE, "node_id":n["id"], "node_type":proto})
    assert config.ok, f"config HTTP {config.status}"
    c = config.json()
    assert c["protocol"] == proto and c["server_port"] == port
    u = admin.request.get(ORIGIN+"/api/v2/server/user", params={**MACHINE, "node_id":n["id"], "node_type":proto})
    assert u.ok and any(x["uuid"]==buyer_uuid for x in u.json()["users"]), "node receives no assigned user"
    if ver is not None: assert c["version"] == ver
    if edited:
        if proto == "shadowsocks": assert c["cipher"] == "aes-256-gcm"
        elif proto == "vless":
            assert c["tls"] == 2
            keys=c["tls_settings"]
            assert keys["server_name"]=="reality.fixture.invalid" and len(keys["private_key"])>=43 and len(keys["public_key"])>=43 and keys["short_id"]
        elif proto == "vmess": assert c["network"]=="ws" and c["networkSettings"]["path"]=="/"
        elif proto == "trojan": assert c["server_name"]=="trojan.fixture.invalid"
        elif proto == "hysteria":
            assert c["up_mbps"]==100 and c["down_mbps"]==200
            assert c["obfs"]==("test-only-obfs" if ver==1 else "salamander")
            if ver==2: assert c["obfs-password"]=="test-only-obfs"
        elif proto == "tuic": assert c["congestion_control"]=="cubic" and c["server_name"]=="tuic.fixture.invalid"
        elif proto == "anytls": assert c["server_name"]=="anytls.fixture.invalid" and len(c["padding_scheme"])>=8
        elif proto in ("http","naive"): assert c["tls"]==1 and c["tls_settings"]["server_name"]==f"{proto}.fixture.invalid"
        elif proto == "socks": assert c["tls"]==0
        elif proto == "mieru": assert c["transport"]=="UDP"
    return c


def check_subscription(admin, token, proto, ver, host, port, edited):
    # Naive is intentionally absent from the Rust supported-client whitelist;
    # record this as a coverage boundary, not a generic test failure.
    client = "mihomo" if proto == "mieru" else "sing-box"
    def fetch():
        r=admin.request.get(ORIGIN+"/api/v1/client/subscribe",params={"token":token,"flag":client},headers={"User-Agent":"FixtureClient"})
        assert r.ok, f"subscription HTTP {r.status}"
        return r
    r=fetch()
    def port_matches(value):
        return port[0] <= value <= port[1] if isinstance(port,tuple) and isinstance(value,int) else value==port
    # The real Rust ClientService has a documented 5s group-node snapshot.
    # Record the immediate stale result, then verify after that exact TTL.
    def matching(resp):
        if proto=="mieru": return host in resp.text()
        return any(o.get("server")==host and port_matches(o.get("server_port")) for o in resp.json()["outbounds"])
    if proto!="naive" and not matching(r):
        print("PROTO CACHE",proto,ver,"edited",edited,"immediate subscription not current; retry after 5s TTL",flush=True)
        time.sleep(5.3)
        r=fetch()
    if proto=="naive":
        assert host not in r.text()
        return "not provided by sing-box; no current Rust client whitelist supports Naive"
    if proto=="mieru":
        assert host in r.text() and "type: mieru" in r.text(), "Mieru absent from Mihomo subscription"
        return "mihomo export present"
    found=[o for o in r.json()["outbounds"] if o.get("server")==host]
    assert len(found)==1, f"expected one outbound for {host}, got {len(found)}"
    o=found[0]
    expected="hysteria2" if proto=="hysteria" and ver==2 else proto
    assert o["type"]==expected, f"outbound type {o['type']} != {expected}"
    assert port_matches(o["server_port"]), f"public port {o['server_port']} != {port}"
    if isinstance(port,tuple):
        assert o["server_ports"]==[f"{port[0]}:{port[1]}"]
    if proto=="tuic":
        assert o.get("uuid") and o.get("password") and not o.get("token")
    if edited:
        if proto=="shadowsocks": assert o["method"]=="aes-256-gcm"
        elif proto=="vless": assert o["tls"]["reality"]["enabled"] and o["tls"]["server_name"]=="reality.fixture.invalid"
        elif proto=="vmess": assert o["transport"]["type"]=="ws"
        elif proto=="trojan": assert o["tls"]["server_name"]=="trojan.fixture.invalid"
        elif proto=="tuic": assert o["congestion_control"]=="cubic" and o["udp_relay_mode"]=="quic"
        elif proto=="anytls": assert o["tls"]["server_name"]=="anytls.fixture.invalid"
        elif proto=="http": assert o["tls"]["enabled"]
    return "sing-box export present"


def check_case(admin, token, buyer_uuid, index, proto, display, ver):
    key=f"{proto}-{ver}" if ver else proto
    name=f"XB protocol audit {key}"
    host=f"proto-{key}.invalid"
    port=42000+index*3
    dl_port=port+1
    public=(port+100,port+102) if proto=="hysteria" and ver==2 else port
    public_text=f"{public[0]}-{public[1]}" if isinstance(public,tuple) else str(public)
    diag=[]
    stage="create"
    try:
        dlg=open_create(admin, proto, display, name, host, port, public_text)
        if ver is not None:
            select(dlg,"协议版本",ver)
        if proto=="tuic":
            expect(dlg.get_by_label("协议版本",exact=True).locator("option[value='4']")).to_have_count(0)
        if proto=="shadowsocks":
            expect(dlg.get_by_label("插件",exact=True)).to_have_count(0)
        if proto=="vless":
            dlg.get_by_role("tab",name="基本信息").click()
            dlg.get_by_label("服务端口",exact=False).fill("65536")
            writes=[]
            def track(req):
                if req.url.endswith(ADMIN+"server/manage/save") and req.method=="POST": writes.append(req.method)
            admin.on("request",track)
            try:
                dlg.get_by_role("button",name="创建节点",exact=True).click()
                assert dlg.is_visible() and not writes and not any(x["name"]==name for x in nodes(admin)), "invalid service port accepted"
                print("PROTO NEGATIVE out-of-range service port rejected",flush=True)
            finally: admin.remove_listener("request",track)
            dlg.get_by_label("服务端口",exact=False).fill(str(port))
        save(admin,dlg,port,f"{key} create",True)
        n=record(admin,name)
        assert n["type"]==proto and n["enabled"] and not n["show"] and n["server_port"]==port
        assert n["port"]==public_text
        stage="initial downlink"
        check_downlink(admin,n,proto,port,ver,False,buyer_uuid)
        stage="show"
        r=row(admin,name)
        expect(r).to_have_count(1)
        with response(admin, ADMIN+"server/manage/batchUpdate","POST") as shown: r.get_by_role("switch").click()
        assert shown.value.ok
        expect(r.get_by_role("switch")).to_be_checked()
        stage="initial subscription"
        diag.append(check_subscription(admin,token,proto,ver,host,public,False))
        stage="edit"
        r.get_by_role("button",name=f"节点 {name} 更多操作").click()
        admin.get_by_role("menuitem",name="编辑信息",exact=True).click()
        dlg=admin.get_by_role("dialog")
        dlg.get_by_label("服务端口",exact=False).fill(str(dl_port))
        dlg.get_by_label("连接端口",exact=False).fill(str(dl_port))
        dlg.get_by_role("tab",name="协议配置").click()
        edit_protocol(dlg,proto,ver)
        save(admin,dlg,dl_port,f"{key} edit",False)
        n=record(admin,name)
        stage="edited downlink"
        check_downlink(admin,n,proto,dl_port,ver,True,buyer_uuid)
        stage="edited subscription"
        check_subscription(admin,token,proto,ver,host,dl_port,True)
        stage="copy"
        before={x["id"] for x in nodes(admin)}
        row(admin,name).get_by_role("button",name=f"节点 {name} 更多操作").click()
        with response(admin, ADMIN+"server/manage/copy","POST") as copied:
            admin.get_by_role("menuitem",name="复制节点",exact=True).click()
        assert copied.value.ok
        expect(admin.get_by_text("已复制，副本未启用",exact=True)).to_be_visible(timeout=7000)
        fresh=[x for x in nodes(admin) if x["id"] not in before]
        assert len(fresh)==1
        c=fresh[0]
        assert not c["show"] and not c["enabled"] and c["relay_port"] is None
        assert c["protocol_settings"]==n["protocol_settings"]
        m=admin.request.post(ORIGIN+"/api/v2/server/machine/nodes",data=MACHINE)
        assert m.ok and all(x["id"]!=c["id"] for x in m.json()["nodes"])
        print("PROTO PASS",key,"create/edit/downlink/subscription/copy",diag,flush=True)
        return None
    except Exception as exc:
        visible=""
        try: visible="; ".join(admin.locator(".error-box").all_text_contents())[:400]
        except Exception: pass
        print("PROTO FAIL",key,stage,type(exc).__name__,str(exc)[:600],visible,flush=True)
        return f"{key}: {stage}"
    finally:
        # Delete only fixture nodes bearing this exact deterministic fixture name.
        ids=[x["id"] for x in nodes(admin) if x["name"]==name]
        if ids:
            dropped=admin.request.post(ORIGIN+ADMIN+"server/manage/batchDelete",data={"ids":ids},headers=auth(admin))
            assert dropped.ok, "cleanup failure"


def exercise_protocol_matrix(admin):
    admin.set_default_timeout(7000)
    login=admin.request.post(ORIGIN+"/api/v1/passport/auth/login",data={"email":BUYER,"password":os.environ["XB_TEST_PASSWORD"]})
    buyer_auth={"Authorization":data(login,"ordinary buyer login")["auth_data"]}
    sub=data(admin.request.get(ORIGIN+"/api/v1/user/getSubscribe",headers=buyer_auth),"ordinary subscription")
    assert sub["plan_id"] and sub["token"]
    failures=[]
    for i, (proto,display,ver) in enumerate(CASES):
        failure=check_case(admin,sub["token"],sub["uuid"],i,proto,display,ver)
        if failure: failures.append(failure)
    print("PROTO MATRIX FAILURES",failures,flush=True)
    assert not failures, failures
