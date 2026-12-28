"""Real browser checks using only the local synthetic PostgreSQL fixture."""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect


def check_system_logs(admin):
    origin = os.environ["XB_TEST_ORIGIN"]
    assert origin.startswith("http://127.0.0.1:")
    assert urlsplit(admin.url).netloc == urlsplit(origin).netloc

    def api_response(endpoint, method="GET"):
        return admin.expect_response(
            lambda r: urlsplit(r.url).path == "/api/v2/fixture/system/" + endpoint
            and r.request.method == method
        )

    # Hold the real config request (without replacing its response) to compare the
    # policy form layout before and after loading, at both viewport sizes.
    previous_viewport = admin.viewport_size
    for viewport in ({"width": 1920, "height": 911}, {"width": 390, "height": 844}):
        admin.set_viewport_size(viewport)
        held = []
        config_pattern = "**/api/v2/fixture/config/fetch"
        def hold_config(route):
            held.append(route)
        admin.route(config_pattern, hold_config)
        try:
            admin.goto("/fixture/ip-ban")
            policy = admin.get_by_role("region", name="IP 防爆破策略", exact=True)
            expect(policy).to_have_attribute("aria-busy", "true")
            ban_heading = admin.get_by_role("heading", name="封禁列表", exact=True)
            expect(ban_heading).to_be_visible()
            expect(admin.get_by_role("button", name="保存策略", exact=True)).to_be_disabled()
            for _ in range(60):
                if held:
                    break
                admin.wait_for_timeout(50)
            assert len(held) == 1
            before = ban_heading.bounding_box()["y"]
            with admin.expect_response(lambda r: urlsplit(r.url).path == "/api/v2/fixture/config/fetch") as config:
                held.pop().continue_()
            assert config.value.ok
            expect(policy).to_have_attribute("aria-busy", "false")
            expect(admin.locator("#ip_ban_minutes")).to_be_visible()
            after = ban_heading.bounding_box()["y"]
            assert abs(before - after) <= 1, (viewport, before, after)
        finally:
            for route in held:
                route.continue_()
            admin.unroute(config_pattern, hold_config)
    admin.set_viewport_size(previous_viewport or {"width": 1280, "height": 720})
    duration = admin.locator("#ip_ban_minutes")
    expect(duration).to_be_visible()
    original = int(duration.input_value())
    changed = original + 1 if original < 43200 else original - 1
    for value in (changed, original):
        duration.fill(str(value))
        with admin.expect_response(lambda r: urlsplit(r.url).path == "/api/v2/fixture/config/save") as saved:
            admin.get_by_role("button", name="保存策略", exact=True).click()
        assert saved.value.ok and saved.value.json()["data"] is True
        assert saved.value.request.post_data_json == {"ip_ban_minutes": value}
        admin.reload()
        expect(duration).to_have_value(str(value))

    # Backend rejects loopback/private targets even if entered manually.
    admin.locator("#ban-ip").fill("127.0.0.1")
    admin.locator("#ban-minutes").fill("10")
    admin.get_by_role("button", name="手动封禁", exact=True).click()
    with api_response("ip-ban/ban", "POST") as rejected:
        admin.get_by_role("dialog").get_by_role("button", name="确认封禁", exact=True).click()
    assert rejected.value.status in (400, 422)
    expect(admin.get_by_text("private, loopback or whitelisted IPs cannot be banned", exact=False)).to_be_visible()

    target = "198.51.100.9"
    admin.locator("#ban-ip").fill(target)
    admin.locator("#ban-note").fill("XB fixture ban")
    admin.get_by_role("button", name="手动封禁", exact=True).click()
    with api_response("ip-ban/ban", "POST") as created:
        admin.get_by_role("dialog").get_by_role("button", name="确认封禁", exact=True).click()
    assert created.value.ok and created.value.json()["data"] == {"ip": target, "minutes": 10}
    row = admin.locator("tbody tr").filter(has_text=target)
    expect(row).to_have_count(1)
    expect(row).to_contain_text("XB fixture ban")
    admin.reload()
    expect(row).to_have_count(1)
    row.get_by_role("button", name="解除封禁", exact=True).click()
    with api_response("ip-ban/unban", "POST") as lifted:
        admin.get_by_role("dialog").get_by_role("button", name="确认解除", exact=True).click()
    assert lifted.value.ok and lifted.value.json()["data"]["existed"] is True
    expect(row).to_have_count(0)
    admin.reload()
    expect(row).to_have_count(0)
    print("Fixture IP policy save/readback, forbidden target, ban/unban/reload passed", flush=True)

    for route, endpoint, cleanup, failure in (
        ("login-logs", "getUserLoginLog", "cleanupLoginLogs", "fixture login failure"),
        ("job-logs", "getJobRunLog", "cleanupJobRunLogs", "fixture job failure"),
        ("mail-logs", "getMailLog", "cleanupMailLogs", "fixture mail failure"),
    ):
        admin.goto("/fixture/" + route)
        search = admin.get_by_label("搜索日志", exact=True)
        expect(search).to_be_visible()
        search.fill("xb-log-fixture-")
        admin.get_by_label("执行结果", exact=True).select_option("failure")
        if route == "mail-logs":
            admin.get_by_role("combobox", name="邮件模板", exact=True).select_option("verify")
        with api_response(endpoint) as filtered:
            admin.get_by_role("button", name="查询", exact=True).click()
        assert filtered.value.ok
        params = parse_qs(urlsplit(filtered.value.url).query)
        assert params["keyword"] == ["xb-log-fixture-"] and params["success"] == ["false"]
        if route == "mail-logs":
            assert params["template_name"] == ["verify"]
        assert filtered.value.json()["data"]["total"] == 11
        expect(admin.locator("tbody tr")).to_have_count(11)
        admin.get_by_label("每页条数", exact=True).select_option("10")
        expect(admin.locator("tbody tr")).to_have_count(10)
        with api_response(endpoint) as next_page:
            admin.get_by_role("button", name="下一页", exact=True).click()
        assert next_page.value.ok
        assert parse_qs(urlsplit(next_page.value.url).query)["current"] == ["2"]
        expect(admin.locator("tbody tr")).to_have_count(1)
        admin.locator("tbody tr").first.get_by_role("button", name="查看日志", exact=False).click()
        admin.get_by_role("menuitem", name="查看详情", exact=True).click()
        detail = admin.get_by_role("dialog")
        expect(detail.get_by_text(failure, exact=True)).to_be_visible()
        detail.get_by_role("button", name="关闭弹窗", exact=True).click()

        # Cancelled preview does not remove rows.
        admin.get_by_role("button", name="清理日志", exact=True).click()
        dialog = admin.get_by_role("dialog")
        dialog.get_by_label("清理范围", exact=True).select_option("7d")
        with api_response(cleanup, "POST") as previewed:
            dialog.get_by_role("button", name="预览清理", exact=True).click()
        assert previewed.value.ok and previewed.value.json()["data"]["matched"] >= 11
        assert previewed.value.json()["data"]["deleted"] == 0
        assert previewed.value.request.post_data_json == {"range": "7d", "dry_run": True}
        dialog.get_by_role("button", name="取消", exact=True).click()
        expect(admin.locator("tbody tr")).to_have_count(1)

        admin.get_by_role("button", name="清理日志", exact=True).click()
        dialog.get_by_role("combobox", name="清理范围", exact=True).select_option("7d")
        with api_response(cleanup, "POST") as previewed_again:
            dialog.get_by_role("button", name="预览清理", exact=True).click()
        assert previewed_again.value.ok
        with api_response(cleanup, "POST") as deleted:
            dialog.get_by_role("button", name="确认清理", exact=True).click()
        assert deleted.value.ok and deleted.value.json()["data"]["deleted"] >= 11
        assert deleted.value.request.post_data_json == {"range": "7d", "dry_run": False}
        expect(dialog).to_have_count(0)
        expect(admin.locator("tbody tr")).to_have_count(0)
        # Read back after a fresh reload; success rows must remain.
        admin.reload()
        search.fill("xb-log-fixture-")
        admin.get_by_label("执行结果", exact=True).select_option("success")
        with api_response(endpoint) as remained:
            admin.get_by_role("button", name="查询", exact=True).click()
        assert remained.value.ok
        assert remained.value.json()["data"]["total"] == 1
        expect(admin.locator("tbody tr")).to_have_count(1)
        expect(admin.locator("tbody tr").first).to_contain_text("xb-log-fixture-recent")
        print(route, "real filters, pagination, detail, cleanup preview/cancel/delete and retention passed", flush=True)
