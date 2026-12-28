"""Real browser + Axum + isolated PostgreSQL fixture for subscription-security parity."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import expect

FIXTURE_EMAIL = "xb-money-inviter@example.org"


def _api(page, suffix):
    return page.expect_response(
        lambda r: urlsplit(r.url).path == f"/api/v2/fixture/system/subscribe-{suffix}"
    )


def check_subscribe_security(admin):
    origin = os.environ["XB_TEST_ORIGIN"]
    assert origin.startswith("http://127.0.0.1:"), "Synthetic fixture only"
    writes = []
    def on_request(request):
        path = urlsplit(request.url).path
        if request.method == "POST" and any(
            path.endswith(s) for s in (
                "/subscribe-guard/ban", "/subscribe-guard/unban",
                "/subscribe-guard/config", "/subscribe-guard/clean-logs",
                "/subscribe-risk/cancel-burn", "/subscribe-risk/config",
                "/subscribe-risk/clean-events",
            )
        ):
            writes.append(path)
    admin.on("request", on_request)
    try:
        # Verify the initial dashboard reserves the real card layout, so the
        # tab bar does not shift when the real statistics response arrives.
        previous_viewport = admin.viewport_size
        admin.set_viewport_size({"width": 1920, "height": 911})
        dashboard_pattern = "**/api/v2/fixture/system/subscribe-guard/dashboard"
        held = []
        def hold_dashboard(route):
            held.append(route)
        admin.route(dashboard_pattern, hold_dashboard)
        try:
            with _api(admin, "guard/logs") as logs:
                admin.goto("/fixture/subscribe-guard")
            assert logs.value.ok
            expect(admin.get_by_role("heading", name="订阅防共享", exact=True)).to_be_visible()
            expect(admin.locator(".metric")).to_have_count(5)
            tabs = admin.get_by_role("tablist", name="防共享分类")
            expect(tabs).to_be_visible()
            stats = admin.locator('[aria-label="订阅统计"]')
            expect(stats).to_have_attribute("aria-busy", "true")
            initial_y = tabs.bounding_box()["y"]
            for _ in range(60):
                if held:
                    break
                admin.wait_for_timeout(50)
            assert len(held) == 1
            with _api(admin, "guard/dashboard") as dashboard:
                held.pop().continue_()
            assert dashboard.value.ok
            expect(stats).to_have_attribute("aria-busy", "false")
            assert abs(initial_y - tabs.bounding_box()["y"]) <= 1
        finally:
            for route in held:
                route.continue_()
            admin.unroute(dashboard_pattern, hold_dashboard)
        # Verify the actual shared page controls at desktop and phone widths.
        metrics = [node.bounding_box() for node in admin.locator(".metric").all()]
        assert tabs.bounding_box()["y"] - max(box["y"] + box["height"] for box in metrics) >= 12
        toolbar = admin.locator(".toolbar")
        controls = [
            toolbar.get_by_role("textbox", name="关键词"),
            toolbar.get_by_role("combobox", name="状态", exact=True),
            toolbar.get_by_role("button", name="开始日期：开始日期", exact=True),
            toolbar.get_by_role("button", name="结束日期：结束日期", exact=True),
            toolbar.get_by_label("保留天数", exact=True),
            toolbar.get_by_role("button", name="清理记录", exact=True),
        ]
        boxes = [control.bounding_box() for control in controls]
        assert max(box["height"] for box in boxes) - min(box["height"] for box in boxes) <= 1
        assert max(box["y"] for box in boxes) - min(box["y"] for box in boxes) <= 1
        controls[2].click()
        picker = admin.get_by_role("dialog", name="开始日期", exact=True)
        picker.get_by_label("日期", exact=True).fill("2000-01-01")
        with _api(admin, "guard/logs") as date_filtered:
            picker.get_by_role("button", name="确定", exact=True).click()
        assert date_filtered.value.ok and "start_ts" in date_filtered.value.request.post_data_json
        admin.get_by_role("button", name="开始日期：2000-01-01", exact=True).click()
        picker.get_by_role("button", name="清除", exact=True).click()
        expect(controls[2]).to_be_visible()
        admin.set_viewport_size({"width": 390, "height": 844})
        toolbar.get_by_role("button", name="筛选", exact=True).click()
        expect(controls[2]).to_be_visible()
        assert admin.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1
        admin.set_viewport_size(previous_viewport or {"width": 1280, "height": 720})
        admin.get_by_role("textbox", name="关键词").fill(FIXTURE_EMAIL)
        row = admin.locator("tbody tr").filter(has_text=FIXTURE_EMAIL).first
        expect(row).to_be_visible()
        with _api(admin, "guard/user-ip-detail") as detail_response:
            row.get_by_role("button", name="详情", exact=True).click()
        assert detail_response.value.ok
        detail = admin.get_by_role("dialog")
        expect(detail.get_by_role("heading", name="拉取日志详情")).to_be_visible()
        expect(detail.get_by_text("最近 24 小时 IP 明细", exact=True)).to_be_visible()
        expect(detail.locator("tbody tr").filter(has_text="192.0.2.1")).to_be_visible()
        expect(detail.locator("tbody tr").filter(has_text="192.0.2.2")).to_be_visible()
        detail.get_by_role("button", name="关闭弹窗").click()

        # Prove a declined destructive confirmation does not submit a request.
        row.get_by_role("button", name="封禁", exact=True).click()
        confirm = admin.get_by_role("dialog")
        expect(confirm.get_by_role("heading", name="封禁用户")).to_be_visible()
        confirm.get_by_role("button", name="取消", exact=True).click()
        expect(row.get_by_role("button", name="封禁", exact=True)).to_be_enabled()
        assert writes == [], writes

        admin.get_by_role("tab", name="可疑用户", exact=True).click()
        expect(admin.locator("tbody tr").filter(has_text=FIXTURE_EMAIL)).to_be_visible()
        with _api(admin, "guard/config") as guard_config:
            admin.get_by_role("tab", name="配置", exact=True).click()
        assert guard_config.value.ok
        guard_data = guard_config.value.json()["data"]
        expect(admin.get_by_label("独立 IP 阈值", exact=True)).to_have_value(str(guard_data["max_unique_ips"]))
        expect(admin.get_by_label("处理方式", exact=True)).to_have_value(guard_data["action_mode"])
        expect(admin.get_by_role("button", name="保存配置", exact=True)).to_be_disabled()

        with _api(admin, "risk/events") as events:
            admin.goto("/fixture/subscribe-risk")
        assert events.value.ok
        expect(admin.get_by_role("heading", name="订阅风控", exact=True)).to_be_visible()
        admin.get_by_role("textbox", name="关键词").fill(FIXTURE_EMAIL)
        event = admin.locator("tbody tr").filter(has_text=FIXTURE_EMAIL).filter(has_text="IP 超限").first
        expect(event).to_be_visible()
        expect(event).to_contain_text("拦截")
        with _api(admin, "risk/config") as risk_config:
            admin.get_by_role("tab", name="配置", exact=True).click()
        assert risk_config.value.ok
        risk_data = risk_config.value.json()["data"]
        expect(admin.get_by_label("独立 IP 上限", exact=True)).to_have_value(str(risk_data["max_unique_ips"]))
        admin.set_viewport_size({"width": 1920, "height": 911})
        switch_box = admin.get_by_role("switch", name="启用 IP 限制", exact=True).locator("..").bounding_box()
        input_box = admin.get_by_label("独立 IP 上限", exact=True).bounding_box()
        assert abs(switch_box["y"] - input_box["y"]) <= 1, (switch_box, input_box)
        assert abs(switch_box["height"] - input_box["height"]) <= 1, (switch_box, input_box)
        admin.set_viewport_size(previous_viewport or {"width": 1280, "height": 720})
        expect(admin.get_by_role("button", name="保存配置", exact=True)).to_be_disabled()

        admin.get_by_role("tab", name="阅后即焚", exact=True).click()
        admin.get_by_role("textbox", name="关键词").fill(FIXTURE_EMAIL)
        burn = admin.locator("tbody tr").filter(has_text=FIXTURE_EMAIL)
        expect(burn).to_contain_text("待轮换")
        burn.get_by_role("button", name="取消轮换", exact=True).click()
        confirm = admin.get_by_role("dialog")
        expect(confirm.get_by_role("heading", name="取消轮换", exact=True)).to_be_visible()
        confirm.get_by_role("button", name="取消", exact=True).click()
        expect(burn.get_by_role("button", name="取消轮换", exact=True)).to_be_enabled()
        assert writes == [], writes
        burn.get_by_role("button", name="取消轮换", exact=True).click()
        with _api(admin, "risk/cancel-burn") as cancelled:
            admin.get_by_role("dialog").get_by_role("button", name="取消轮换", exact=True).click()
        assert cancelled.value.ok
        assert cancelled.value.json()["data"]["cancelled"] is True
        expect(burn).to_contain_text("已取消")
        expect(burn.get_by_role("button", name="取消轮换", exact=True)).to_have_count(0)
        admin.reload()
        admin.get_by_role("tab", name="阅后即焚", exact=True).click()
        expect(admin.locator("tbody tr").filter(has_text=FIXTURE_EMAIL)).to_contain_text("已取消")
        assert writes == ["/api/v2/fixture/system/subscribe-risk/cancel-burn"], writes
        print("subscription guard/risk: real logs, IP details, filters, configuration readback, declined ban/burn and persisted cancellation verified", flush=True)
    finally:
        admin.remove_listener("request", on_request)
