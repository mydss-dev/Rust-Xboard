"""Run the built SPAs on the ephemeral Axum server with synthetic PostgreSQL data."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

origin = os.environ["XB_TEST_ORIGIN"]
assert origin.startswith("http://127.0.0.1:")
email = "xb@example.org"


def check_templates(page):
    """Save inactive variants only. Verify the persisted text in a fresh editor."""
    for kind, body, edit in [
        ("subscription", '{"outbounds":[]}', "编辑"),
        ("mail", "<p>{{code}}</p>", "编辑模板"),
    ]:
        page.goto(f"/fixture/{kind}-templates")
        name = f"xb-browser-{kind}"
        page.get_by_role("button", name="新增模板", exact=True).click()
        editor = page.get_by_role("dialog")
        editor.locator('input[aria-label="模板名称"]').fill(name)
        if kind == "mail":
            editor.locator("#mail-subject").fill("XB test")
        editor.locator("textarea").fill(body)
        editor.get_by_role("button", name="保存模板", exact=True).click()
        editor.wait_for(state="hidden")
        page.reload()
        row = page.locator("tbody tr").filter(has_text=name)
        row.locator("button[aria-label]").first.click()
        page.get_by_role("menuitem", name=edit, exact=True).click()
        assert editor.locator("textarea").input_value() == body
        if kind == "mail":
            assert editor.locator("#mail-subject").input_value() == "XB test"
        print(kind, "template saved, reloaded and reopened", flush=True)


def exercise(browser, admin):
    context = browser.new_context(base_url=origin)
    page = context.new_page()
    page.set_default_timeout(10000)
    failures = []
    seen = set()

    def track(response):
        path = urlsplit(response.url).path
        if response.status >= 400:
            failures.append((path, response.status))
        if path.startswith("/api/") and response.ok:
            seen.add(path)

    page.on("response", track)
    page.on("pageerror", lambda error: failures.append(error.name))
    try:
        page.goto("/fixture/users" if admin else "/login")
        page.locator("#email").fill(email)
        page.locator("#password").fill(os.environ["XB_TEST_PASSWORD"])
        page.locator('button[type="submit"]').click()
        if admin:
            page.locator("tbody").get_by_text(email, exact=True).first.wait_for()
            page.locator("tbody").get_by_text("15.00", exact=True).first.wait_for()
            page.reload()
            page.locator("tbody").get_by_text(email, exact=True).first.wait_for()
            page.get_by_role("searchbox", name="搜索菜单").fill("订单管理")
            page.locator('a[href="/fixture/orders"]').first.click()
            page.locator("tbody").get_by_text("xb-import", exact=True).first.wait_for()
            page.locator("tbody").get_by_text("9.90", exact=True).first.wait_for()
            page.goto("/fixture/nodes")
            page.get_by_text("src", exact=True).first.wait_for()
            check_templates(page)
            expected = {"/api/v2/" + endpoint for endpoint in (
                "passport/auth/login", "user/info", "fixture/server/group/fetch",
                "fixture/user/fetch", "fixture/order/fetch", "fixture/server/manage/getNodes",
                "fixture/subscription/template/save", "fixture/mail/template/save")}
        else:
            page.wait_for_url("**/dashboard")
            # The header also shows the subscribed plan. Wait for the catalogue itself.
            with page.expect_response(lambda r: urlsplit(r.url).path == "/api/v1/user/plan/fetch") as plans:
                page.goto("/plans")
            assert plans.value.ok
            page.get_by_role("heading", name="Plan", exact=True).first.wait_for()
            page.goto("/orders")
            page.get_by_text("xb-import", exact=True).first.wait_for()
            page.goto("/recharge")
            page.get_by_text("充值记录", exact=True).first.wait_for()
            page.get_by_text("查看未完成订单", exact=True).first.wait_for()
            expected = {"/api/v1/" + endpoint for endpoint in (
                "passport/auth/login", "user/info", "user/getSubscribe",
                "user/plan/fetch", "user/order/fetch", "user/order/getPaymentMethod")}
        assert not expected - seen, expected - seen
        assert not failures, failures
    except Exception:
        print("Failed page", urlsplit(page.url).path, flush=True)
        raise
    finally:
        print("admin" if admin else "user", "API paths", sorted(seen), "errors", failures, flush=True)
        context.close()


with sync_playwright() as playwright:
    chrome = playwright.chromium.launch(channel="chrome", headless=True)
    try:
        exercise(chrome, False)
        exercise(chrome, True)
    finally:
        chrome.close()
