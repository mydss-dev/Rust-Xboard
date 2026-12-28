"""Run the built SPAs on the ephemeral Axum server with synthetic PostgreSQL data."""
import os
import base64
import hashlib
import hmac
import time
import struct
import zlib
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from smoke_node_auth import check_node_auth_settings
from smoke_redis_cache import check_redis_cache
from smoke_subscribe_security import check_subscribe_security
from smoke_system_logs import check_system_logs
from smoke_telegram_suite import check_telegram_suite
from smoke_notices import check_notices
from smoke_plans_gifts import exercise_plans_gifts
from smoke_auth_links import exercise_auth_links
from smoke_business_e2e import exercise_business_e2e
from smoke_protocol_matrix import exercise_protocol_matrix

origin = os.environ["XB_TEST_ORIGIN"]
assert origin.startswith("http://127.0.0.1:")
email = "xb@example.org"


def assert_success(response):
    """Report API failure without dumping request/session credentials."""
    if not response.ok:
        try:
            message = response.json().get("message", "")
        except Exception:
            message = ""
        raise AssertionError(f"{urlsplit(response.url).path}: HTTP {response.status} {message}")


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
            page.goto("/orders?trade_no=xb-import")
            page.get_by_text("xb-import", exact=True).first.wait_for()
            page.get_by_role('button', name='继续支付', exact=True).click()
            payment_dialog = page.get_by_role('dialog')
            payment_dialog.get_by_role('button', name='Fixture fee quote only', exact=False).click()
            expect(payment_dialog.get_by_text('应付金额', exact=True).locator('..')).to_contain_text('11.15')
            # This is an isolated quote; never submit the payment to a gateway.
            payment_dialog.get_by_role('button', name='取消', exact=True).click()
            page.goto('/orders?trade_no=xb-reconciliation-fixture')
            expect(page.get_by_text('旧套餐折抵', exact=True).locator('..')).to_contain_text('2.80')
            expect(page.get_by_text('应付金额', exact=True).locator('..')).to_contain_text('13.84')
            expect(page.get_by_text('剩余折抵余额', exact=True).locator('..')).to_contain_text('0.20')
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


def fixture_png():
    """A real, tiny RGBA PNG generated locally; not a network image."""
    def chunk(kind, body):
        return (struct.pack('>I', len(body)) + kind + body
                + struct.pack('>I', zlib.crc32(kind + body)))

    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress((b'\x00' + b'\xff\x00\x00\xff' * 2) * 2))
            + chunk(b'IEND', b''))


def expect_api(page, path):
    return page.expect_response(lambda r: urlsplit(r.url).path == path)


def check_secret_saves(admin):
    """Writes only synthetic fixture credentials; readback must remain masked."""
    admin.goto('/fixture/settings')
    admin.get_by_role('tab', name='邮件', exact=True).click()
    admin.get_by_label('SMTP 密码', exact=True).fill('fixture-smtp-password')
    with expect_api(admin, '/api/v2/fixture/config/save') as saved:
        admin.get_by_role('button', name='保存当前分类', exact=True).click()
    assert saved.value.ok
    expect(admin.get_by_label('SMTP 密码', exact=True)).to_have_value('••••••••')
    admin.goto('/fixture/payments')
    admin.get_by_role('button', name='新增渠道', exact=True).click()
    editor = admin.get_by_role('dialog')
    editor.get_by_label('名称', exact=True).fill('XB fixture masked channel')
    editor.get_by_label('支付网关', exact=True).select_option('EPay')
    editor.get_by_role('tab', name='EPay 配置', exact=True).click()
    editor.get_by_label('支付网关地址', exact=True).fill('https://example.com/')
    editor.get_by_label('商户ID', exact=True).fill('fixture-pid')
    editor.get_by_label('通信密钥', exact=True).fill('fixture-payment-key-v1')
    with expect_api(admin, '/api/v2/fixture/payment/save') as created:
        editor.get_by_role('button', name='创建渠道', exact=True).click()
    assert_success(created.value)
    editor.wait_for(state='hidden')
    row = admin.locator('tbody tr').filter(has_text='XB fixture masked channel')
    row.get_by_role('button', name='渠道 XB fixture masked channel 更多操作').click()
    admin.get_by_role('menuitem', name='编辑信息', exact=True).click()
    editor.get_by_role('tab', name='EPay 配置', exact=True).click()
    expect(editor.get_by_label('通信密钥', exact=True)).to_have_value('••••••••')
    editor.get_by_label('通信密钥', exact=True).fill('fixture-payment-key-v2')
    with expect_api(admin, '/api/v2/fixture/payment/save') as changed:
        editor.get_by_role('button', name='保存更改', exact=True).click()
    assert_success(changed.value)
    editor.wait_for(state='hidden')
    expect(row).to_have_count(1)
    print('fixture SMTP save and payment create/change acknowledged and masked readback passed', flush=True)


def fixture_totp(secret):
    raw = base64.b32decode(secret.upper() + '=' * (-len(secret) % 8))
    digest = hmac.new(raw, struct.pack('>Q', int(time.time()) // 30), hashlib.sha1).digest()
    offset = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[offset:offset+4])[0] & 0x7fffffff) % 1000000:06d}"


def check_admin_two_factor(browser, admin):
    """A genuine TOTP binding followed by a recovery-code login in a fresh context."""
    password = os.environ['XB_TEST_PASSWORD']
    admin.get_by_role('button', name='账户菜单').click()
    admin.get_by_role('menuitem', name='双重验证', exact=True).click()
    dialog = admin.get_by_role('dialog')
    dialog.get_by_role('button', name='开启全局', exact=True).click()
    dialog.locator('#two-factor-password').fill(password)
    with expect_api(admin, '/api/v2/fixture/twoFactor/global') as global_on:
        dialog.get_by_role('button', name='确认', exact=True).click()
    assert global_on.value.ok
    dialog.get_by_role('button', name='绑定验证器', exact=True).click()
    dialog.locator('#two-factor-password').fill(password)
    with expect_api(admin, '/api/v2/fixture/twoFactor/setup') as setup:
        dialog.get_by_role('button', name='确认', exact=True).click()
    assert setup.value.ok
    secret = dialog.get_by_text('手动密钥：', exact=False).inner_text().split('：', 1)[1].strip()
    dialog.locator('#verification-token').fill(fixture_totp(secret))
    with expect_api(admin, '/api/v2/fixture/twoFactor/confirm') as bound:
        dialog.get_by_role('button', name='确认', exact=True).click()
    assert bound.value.ok
    recovery = dialog.locator('ul code').first.inner_text()
    unused_recovery = dialog.locator('ul code').nth(1).inner_text()
    dialog.get_by_role('button', name='已保存', exact=True).click()
    dialog.get_by_role('button', name='关闭', exact=True).click()
    fresh = browser.new_context(base_url=origin)
    try:
        login = fresh.new_page()
        login.set_default_timeout(15000)
        login.goto('/fixture/users')
        login.locator('#email').fill(email)
        login.locator('#password').fill(password)
        with expect_api(login, '/api/v2/passport/auth/login') as challenge:
            login.locator('button[type="submit"]').click()
        assert challenge.value.ok and challenge.value.json()['data']['requires_two_factor'] is True
        login.locator('#two-factor-code').fill('invalid-recovery')
        with expect_api(login, '/api/v2/passport/auth/loginTwoFactor') as rejected:
            login.locator('button[type="submit"]').click()
        assert rejected.value.status in (400, 422)
        login.locator('#two-factor-code').fill(recovery)
        with expect_api(login, '/api/v2/passport/auth/loginTwoFactor') as verified:
            login.locator('button[type="submit"]').click()
        assert verified.value.ok
        login.locator('tbody').get_by_text(email, exact=True).first.wait_for()
        print('fixture admin TOTP setup, invalid challenge response and recovery-code sign-in passed', flush=True)
    finally:
        fresh.close()
    return unused_recovery


def exercise_first_batch(browser):
    """Register without optional email verification, then exercise real ticket interactions."""
    new_email = 'xb-browser-register@example.org'
    subject = 'XB browser parity ticket'
    password = os.environ['XB_TEST_PASSWORD']
    user_context = browser.new_context(base_url=origin)
    admin_context = browser.new_context(base_url=origin)
    page = user_context.new_page()
    admin = admin_context.new_page()
    page.set_default_timeout(15000)
    admin.set_default_timeout(15000)
    try:
        page.goto('/register')
        page.locator('#email').fill(email)
        page.locator('#password').fill(password)
        page.locator('#confirmPassword').fill(password)
        # Fixture registration does not require email verification.
        page.locator('#email_code').wait_for(state='hidden')
        with expect_api(page, '/api/v1/passport/auth/register') as duplicate:
            page.locator('button[type="submit"]').click()
        assert duplicate.value.status == 400, duplicate.value.status
        assert '/register' in page.url
        # On failure, values remain available for correction.
        assert page.locator('#email').input_value() == email
        page.locator('#email').fill(new_email)
        with expect_api(page, '/api/v1/passport/auth/register') as registered:
            page.locator('button[type="submit"]').click()
        assert registered.value.ok
        page.wait_for_url('**/dashboard')
        page.goto('/tickets')
        page.get_by_role('button', name='新建工单', exact=True).click()
        form = page.get_by_role('dialog')
        form.get_by_placeholder('请输入工单主题').fill(subject)
        form.get_by_placeholder('请描述你遇到的问题').fill('User fixture message')
        with expect_api(page, '/api/v1/user/ticket/upload') as malformed:
            form.get_by_label('添加图片').set_input_files({
                'name': 'invalid.png', 'mimeType': 'image/png', 'buffer': b'not an image',
            })
        assert malformed.value.status == 422, malformed.value.status
        assert malformed.value.json()["message"] == "仅支持 PNG / JPEG / GIF / WebP 图片"
        assert form.get_by_alt_text('待发送图片').count() == 0
        with expect_api(page, '/api/v1/user/ticket/upload') as uploaded:
            form.get_by_label('添加图片').set_input_files({
                'name': 'ticket.png', 'mimeType': 'image/png', 'buffer': fixture_png(),
            })
        assert uploaded.value.ok
        form.get_by_alt_text('待发送图片').wait_for()
        with expect_api(page, '/api/v1/user/ticket/save') as saved:
            form.get_by_role('button', name='提交工单', exact=True).click()
        assert saved.value.ok
        form.wait_for(state='hidden')
        row = page.locator('.ticket-list-row').filter(has_text=subject)
        row.get_by_text('待回复', exact=True).wait_for()
        row.click()
        conversation = page.get_by_label('工单会话', exact=True)
        conversation.get_by_text('User fixture message', exact=True).wait_for()
        image = conversation.get_by_alt_text('工单图片').first
        image.wait_for()
        page.wait_for_function('(img) => img.naturalWidth > 0', arg=image.element_handle())

        admin.goto('/fixture/tickets')
        admin.locator('#email').fill(email)
        admin.locator('#password').fill(password)
        admin.locator('button[type="submit"]').click()
        admin_row = admin.locator('tbody tr').filter(has_text=subject)
        admin_row.get_by_text('待回复', exact=True).wait_for()
        admin_row.get_by_role('button', name='查看工单', exact=False).click()
        admin.get_by_role('menuitem', name='查看对话', exact=True).click()
        dialog = admin.get_by_role('dialog')
        dialog.get_by_text('User fixture message', exact=True).wait_for()
        admin_image = dialog.get_by_alt_text('工单图片').first
        admin_image.wait_for()
        admin.wait_for_function('(img) => img.naturalWidth > 0', arg=admin_image.element_handle())
        dialog.locator('#ticket-reply-draft').fill('Admin fixture reply')
        with expect_api(admin, '/api/v2/fixture/ticket/upload') as admin_uploaded:
            dialog.get_by_label('添加图片').set_input_files({
                'name': 'admin.png', 'mimeType': 'image/png', 'buffer': fixture_png(),
            })
        assert admin_uploaded.value.ok
        dialog.get_by_alt_text('待发送图片').wait_for()
        with expect_api(admin, '/api/v2/fixture/ticket/reply') as replied:
            dialog.get_by_role('button', name='发送回复', exact=True).click()
        assert replied.value.ok
        dialog.get_by_text('Admin fixture reply', exact=True).wait_for()

        page.reload()
        row.get_by_text('已回复', exact=True).wait_for()
        row.click()
        conversation.get_by_text('Admin fixture reply', exact=True).wait_for()
        expect(conversation.get_by_alt_text('工单图片')).to_have_count(2)
        conversation.get_by_label('回复内容').fill('User follow-up')
        with expect_api(page, '/api/v1/user/ticket/reply') as followup:
            conversation.get_by_role('button', name='发送回复').click()
        assert followup.value.ok
        row.get_by_text('待回复', exact=True).wait_for()
        page.reload()
        row.get_by_text('待回复', exact=True).wait_for()
        row.click()
        conversation.get_by_text('User follow-up', exact=True).wait_for()
        conversation.get_by_role('button', name='关闭工单').click()
        with expect_api(page, '/api/v1/user/ticket/close') as closed:
            page.get_by_role('dialog').get_by_role('button', name='确认关闭').click()
        assert closed.value.ok
        row.get_by_text('已关闭', exact=True).wait_for()
        with expect_api(admin, '/api/v2/fixture/order/reconciliation/fetch') as reconciliation:
            admin.goto('/fixture/reconciliation')
        assert reconciliation.value.ok
        admin.get_by_role('heading', name='支付对账', exact=True).wait_for()
        for callback, button, confirm, terminal in (
            ('xb-fixture-confirm', '确认收款', '确认收款', '已确认收款'),
            ('xb-fixture-refund', '标记已退款', '确认标记已退款', '已标记退款'),
        ):
            ledger_row = admin.locator('tbody tr').filter(has_text=callback)
            ledger_row.get_by_text('待处理', exact=True).wait_for()
            ledger_row.get_by_role('button', name=button, exact=True).click()
            confirmation = admin.get_by_role('dialog')
            with expect_api(admin, '/api/v2/fixture/order/reconciliation/update') as marked:
                confirmation.get_by_role('button', name=confirm, exact=True).click()
            assert marked.value.ok
            ledger_row.get_by_text(terminal, exact=True).wait_for()
            assert ledger_row.get_by_role('button', name='确认收款', exact=True).count() == 0
        print('first-batch browser registration, duplicate rejection, attachment, ticket status and reconciliation marks passed', flush=True)
        failures = []
        for label, check in [
            ("SMTP/payment settings", lambda: check_secret_saves(admin)),
            ("node authentication", lambda: check_node_auth_settings(admin)),
            ("Redis cache state", lambda: check_redis_cache(admin)),
            ("subscription security", lambda: check_subscribe_security(admin)),
            ("IP ban and system logs", lambda: check_system_logs(admin)),
            ("Telegram Suite", lambda: check_telegram_suite(admin)),
            ("login notices", lambda: check_notices(browser, admin)),
            ("plans and gift cards", lambda: exercise_plans_gifts(browser)),
            ("business e2e", lambda: exercise_business_e2e(browser, admin)),
            ("protocol matrix", lambda: exercise_protocol_matrix(admin)),
            ("administrator 2FA and auth links", lambda: exercise_auth_links(
                browser, origin, check_admin_two_factor(browser, admin))),
        ]:
            try:
                admin.goto('/fixture/users')
                check()
            except Exception:
                traceback.print_exc()
                failures.append(label)
        assert not failures, failures
    finally:
        user_context.close()
        admin_context.close()


with sync_playwright() as playwright:
    chrome = playwright.chromium.launch(channel="chrome", headless=True)
    try:
        exercise(chrome, False)
        exercise(chrome, True)
        exercise_first_batch(chrome)
    finally:
        chrome.close()
