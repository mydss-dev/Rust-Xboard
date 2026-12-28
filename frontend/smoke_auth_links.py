"""Second-batch auth browser tests against the ephemeral real Axum/PG/Redis fixture.

Call exercise_auth_links after enabling fixture mail-link login and binding the
fixture administrator's 2FA. Rust fixture must seed TEMP_TOKEN_<hex> for an
ordinary non-admin and the bound admin, with enough TTL for the smoke suite.
The provided recovery code must be an unused code from the fixture binding.
No real mail is sent; the ordinary-user mail action uses a nonexistent fixture
address and the two seeded tokens simulate received mail.
"""
import os
import uuid
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect


def api_response(page, path):
    return page.expect_response(lambda response: urlsplit(response.url).path == path)


def exercise_auth_links(browser, origin, admin_recovery_code):
    assert origin.startswith("http://127.0.0.1:")
    ordinary_token = os.environ["XB_TEST_ORDINARY_MAIL_TOKEN"]
    admin_token = os.environ["XB_TEST_ADMIN_MAIL_TOKEN"]
    ordinary_email = os.environ["XB_TEST_ORDINARY_EMAIL"]
    assert ordinary_token != admin_token
    assert admin_recovery_code
    path = "/api/v1/passport/auth/token2Login"
    ordinary = browser.new_context(base_url=origin)
    protected = browser.new_context(base_url=origin)
    try:
        page = ordinary.new_page()
        page.set_default_timeout(15000)
        page.goto("/login")
        page.get_by_role("button", name="邮件快捷登录", exact=True).click()
        page.locator("#email").fill(f"no-user-{uuid.uuid4().hex}@example.org")
        # Nonexistent user deliberately gets a privacy-preserving success;
        # valid synthetic mail tokens below exercise the actual exchange.
        with api_response(page, "/api/v1/passport/auth/loginWithMailLink") as sent:
            page.get_by_role("button", name="发送登录链接", exact=True).click()
        assert sent.value.ok and sent.value.json()["data"] is True
        expect(page.get_by_role("status").filter(has_text="若邮箱已注册")).to_be_visible()
        assert page.evaluate("localStorage.getItem('site-auth-token')") is None

        # Legacy mail links are still accepted and use the same real endpoint.
        with api_response(page, path) as exchanged:
            page.goto(f"/#/login?verify={ordinary_token}&redirect=plans")
        assert exchanged.value.ok
        bearer = exchanged.value.json()["data"]["auth_data"]
        assert bearer.startswith("Bearer ")
        assert exchanged.value.json()["data"]["is_admin"] is False
        page.wait_for_url("**/plans")
        assert "verify=" not in page.url
        assert page.evaluate("localStorage.getItem('site-auth-token')") == bearer
        profile = ordinary.request.get("/api/v1/user/info",
                                       headers={"Authorization": bearer})
        assert profile.ok and profile.json()["data"]["email"] == ordinary_email

        # Real authenticated quick-login URL; only follow the returned local
        # route/query, never make a request to the fixture's configured host.
        quick = ordinary.request.post("/api/v1/passport/auth/getQuickLoginUrl",
                                      data={"auth_data": bearer, "redirect": "/dashboard"})
        assert quick.ok
        quick_url = urlsplit(quick.json()["data"])
        params = parse_qs(quick_url.query or quick_url.fragment.partition("?")[2])
        quick_token = params["verify"][0]
        with api_response(page, path) as quick_exchange:
            page.goto(f"/login?verify={quick_token}&redirect=dashboard")
        assert quick_exchange.value.ok
        page.wait_for_url("**/dashboard")
        assert page.evaluate("localStorage.getItem('site-auth-token')").startswith("Bearer ")

        # Replay and absent/expired token must not issue a new credential.
        failure = browser.new_context(base_url=origin)
        try:
            rejected = failure.new_page()
            for token in (ordinary_token, quick_token, uuid.uuid4().hex):
                with api_response(rejected, path) as response:
                    rejected.goto(f"/login?verify={token}")
                assert response.value.status == 400
                expect(rejected.get_by_text("Token error", exact=True)).to_be_visible()
                assert rejected.evaluate("localStorage.getItem('site-auth-token')") is None
                assert urlsplit(rejected.url).query == ""
        finally:
            failure.close()

        # A valid temporary token is not sufficient for a 2FA-protected
        # administrator. Assert the exact API response and absence of session.
        admin = protected.new_page()
        admin.set_default_timeout(15000)
        with api_response(admin, path) as challenge:
            admin.goto(f"/login?verify={admin_token}&redirect=dashboard")
        assert challenge.value.ok
        result = challenge.value.json()["data"]
        assert result["requires_two_factor"] is True
        assert result["auth_data"] == "" and result["token"] == ""
        assert result["two_factor_token"]
        expect(admin.get_by_role("heading", name="双重验证")).to_be_visible()
        assert admin.evaluate("localStorage.getItem('site-auth-token')") is None
        unauth = protected.request.get("/api/v2/fixture/user/fetch")
        assert unauth.status in (401, 403)
        replay = protected.request.get(path, params={"verify": admin_token})
        assert replay.status == 400
        admin.locator("#two-factor-code").fill("invalid-recovery")
        with api_response(admin, "/api/v1/passport/auth/loginTwoFactor") as failed:
            admin.get_by_role("button", name="验证并登录", exact=True).click()
        assert failed.value.status in (400, 422)
        assert admin.evaluate("localStorage.getItem('site-auth-token')") is None
        admin.locator("#two-factor-code").fill(admin_recovery_code)
        with api_response(admin, "/api/v1/passport/auth/loginTwoFactor") as verified:
            admin.get_by_role("button", name="验证并登录", exact=True).click()
        assert verified.value.ok
        admin_bearer = verified.value.json()["data"]["auth_data"]
        admin.wait_for_url("**/dashboard")
        assert admin.evaluate("localStorage.getItem('site-auth-token')") == admin_bearer
        assert result["two_factor_token"]
        # Prove privilege is recovered only after the second factor.
        admin_api = protected.request.get("/api/v2/fixture/user/fetch",
                                          headers={"Authorization": admin_bearer})
        assert admin_api.ok
        print("auth browser: enabled mail form, legacy link, ordinary quick login, expiry/replay rejection, admin 2FA rejection/recovery, admin permission verified", flush=True)
    finally:
        ordinary.close()
        protected.close()
