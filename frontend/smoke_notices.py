"""Second-batch announcement browser checks, using only the ephemeral XB fixture API."""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect


def check_notices(browser, admin):
    origin = os.environ["XB_TEST_ORIGIN"]
    assert origin.startswith("http://127.0.0.1:")
    assert urlsplit(admin.url).netloc == urlsplit(origin).netloc
    # Create enough real fixture records to span the Rust fixed five-item pages.
    # Use the already-authenticated fixture admin session, never intercept a response.
    admin.goto("/fixture/notices")
    selector = admin.get_by_label("登录公告弹窗", exact=True)
    expect(selector).to_be_enabled()
    marker = "XB browser notice fixture "
    notices = admin.evaluate(
        """async (marker) => {
          const token = sessionStorage.getItem('xboard-admin:session:v1');
          if (!token) throw new Error('Fixture admin session missing');
          const headers = {Authorization:token,'Content-Type':'application/json'};
          for (let i=1; i<=8; i++) {
            const response=await fetch('/api/v2/fixture/notice/save', {
              method:'POST',headers,body:JSON.stringify({
                title:marker+i, content:'<p>XB notice fixture body distinct '+i+'</p>',
                tags:[], img_url:null, show:i!==8
              })
            });
            if (!response.ok || (await response.json()).data!==true)
              throw new Error('Fixture notice create failed');
          }
          const response=await fetch('/api/v2/fixture/notice/fetch',{headers});
          if (!response.ok) throw new Error('Fixture notice list failed');
          return (await response.json()).data.filter(row=>row.title.startsWith(marker));
        }""",
        marker,
    )
    assert len(notices) == 8
    oldest = next(row for row in notices if row["title"] == marker + "1")
    hidden = next(row for row in notices if row["title"] == marker + "8")

    admin.reload()
    selector = admin.get_by_label("登录公告弹窗", exact=True)
    expect(selector).to_be_enabled()
    expect(selector.locator(f'option[value="{hidden["id"]}"]')).to_be_disabled()

    def change_popup(value):
        with admin.expect_response(
            lambda r: urlsplit(r.url).path == "/api/v2/fixture/config/save"
            and r.request.method == "POST"
        ) as saved:
            selector.select_option(str(value))
        assert saved.value.ok and saved.value.json()["data"] is True
        assert saved.value.request.post_data_json == {"login_popup_notice_id": value}
        expect(selector).to_have_value(str(value))
        admin.reload()
        expect(selector).to_have_value(str(value))
        expect(selector).to_be_enabled()

    def login_user():
        context = browser.new_context(base_url=origin)
        page = context.new_page()
        page.set_default_timeout(15000)
        popup_requests = []
        notice_pages = []

        def track(response):
            path = urlsplit(response.url).path
            if path == "/api/v1/user/notice/popup":
                popup_requests.append(response)
            if path == "/api/v1/user/notice/fetch" and response.ok:
                notice_pages.append(int(parse_qs(urlsplit(response.url).query).get("current", ["1"])[0]))

        page.on("response", track)
        try:
            page.goto("/login")
            page.locator("#email").fill("xb@example.org")
            page.locator("#password").fill(os.environ["XB_TEST_PASSWORD"])
            with page.expect_response(lambda r: urlsplit(r.url).path == "/api/v1/user/notice/popup") as popup:
                page.locator('button[type="submit"]').click()
            assert popup.value.ok
            page.wait_for_url("**/dashboard")
            return context, page, popup.value.json()["data"], popup_requests, notice_pages
        except Exception:
            context.close()
            raise

    # An explicit selected (older) published notice is shown once after real sign-in.
    change_popup(oldest["id"])
    context, page, popup, requests, pages = login_user()
    try:
        assert popup["id"] == oldest["id"], popup
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_role("heading", name=oldest["title"], exact=True)).to_be_visible()
        expect(dialog.get_by_text("XB notice fixture body distinct 1", exact=True)).to_be_visible()
        dialog.get_by_role("button", name="我知道了", exact=True).click()
        expect(dialog).to_have_count(0)
        page.get_by_role("link", name="全部公告", exact=True).click()
        search = page.get_by_label("搜索公告", exact=True)
        expect(search).to_be_visible()
        # This older notice is not in the initial five. Search its full body, not only title.
        search.fill("XB notice fixture body distinct 1")
        notice_list = page.get_by_label("公告列表", exact=True)
        expect(notice_list.get_by_role("link")).to_have_count(1)
        notice_list.get_by_role("link", name=oldest["title"], exact=False).click()
        reader = page.get_by_label("公告正文", exact=True)
        expect(reader.get_by_role("heading", name=oldest["title"], exact=True)).to_be_visible()
        assert 1 in pages and 2 in pages, pages
        expect(dialog).to_have_count(0)
        assert len(requests) == 1
        # Reload the protected page, then wait for actual loaded content: a stored token is not a login.
        page.reload()
        expect(reader.get_by_role("heading", name=oldest["title"], exact=True)).to_be_visible()
        expect(dialog).to_have_count(0)
        assert len(requests) == 1
    finally:
        context.close()

    # The latest/default selector also goes through saved global settings and the real backend.
    change_popup(-1)
    context, page, popup, requests, pages = login_user()
    try:
        assert popup["id"] != oldest["id"] and popup["id"] != hidden["id"]
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_role("heading", name=popup["title"], exact=True)).to_be_visible()
        dialog.get_by_role("button", name="我知道了", exact=True).click()
        expect(dialog).to_have_count(0)
    finally:
        context.close()

    # Disabled response must be a genuine null, not an absent or hidden request.
    change_popup(0)
    context, page, popup, requests, pages = login_user()
    try:
        assert popup is None
        expect(page.get_by_role("link", name="全部公告", exact=True)).to_be_visible()
        expect(page.get_by_role("dialog")).to_have_count(0)
        assert len(requests) == 1
    finally:
        context.close()

    print("Second-batch notice selection/readback, hidden guard, real multi-page search, single login popup, latest and disabled passed", flush=True)
