"""Second-batch plan and gift browser smoke on the disposable PostgreSQL/Axum fixture.

Call exercise_plans_gifts(browser) from the existing smoke runner. Required additional
fixture state (create before launching the browser, not against production):
- settings currency="USD", currency_symbol="$".
- Plan 'XB hidden fixture': transfer_enable=10737418240, prices={"reset_traffic":500},
  show=false, sell=false, renew=false, capacity_limit=0.
- Plan 'XB mixed fixture': transfer_enable=10737418240,
  prices={"monthly":1000,"onetime":2000}, show=true, sell=true, renew=true.
- User xb-money-active@example.org: current hidden plan, expires > now,
  transfer_enable=10737418240, u=10737418240, d=0, banned=false, balance=0,
  invite_user_id referencing an independent synthetic user (not the fixture's id=91).
- User xb-money-expired@example.org: current hidden plan, expires < now,
  transfer_enable=10737418240, banned=false, balance=0.
  Both users use the existing random fixture password hash; neither has existing orders.
- General gift-card template, name 'XB money gift fixture', active, type=1,
  rewards={"balance":1000,"transfer_enable":2.0,"invite_reward_rate":0.2},
  special_config={"festival_bonus":1.5,"start_time":unix_now-3600,
                  "end_time":unix_now+3600}, admin_id=91.
  Code 'XB-MONEY-GIFT-01', status=0, usage_count=0, max_usage=1,
  valid expiry. Template reward GB becomes bytes at redeem.
- Fixture is disposable. The function creates/cancels positive-price unpaid orders
  and consumes the synthetic gift code, using only same-origin HTTP.
  No payment checkout, no gateway request, no production data.
"""

import os
from urllib.parse import urlsplit

from playwright.sync_api import expect


def _response(page, endpoint):
    return page.expect_response(lambda r: urlsplit(r.url).path == endpoint)


def _login(page, email):
    page.goto('/login')
    page.locator('#email').fill(email)
    page.locator('#password').fill(os.environ['XB_TEST_PASSWORD'])
    with _response(page, '/api/v1/passport/auth/login') as login:
        page.locator('button[type="submit"]').click()
    assert login.value.ok
    page.wait_for_url('**/dashboard')


def _plans(page):
    with _response(page, '/api/v1/user/plan/fetch') as fetched:
        page.goto('/plans')
    assert fetched.value.ok
    plans = fetched.value.json()['data']
    mixed = next(plan for plan in plans if plan['name'] == 'XB mixed fixture')
    assert mixed['month_price'] == 1000 and mixed['onetime_price'] == 2000
    assert all(plan['name'] != 'XB hidden fixture' for plan in plans)
    cards = page.locator('.plan-card').filter(has=page.get_by_role('heading', name='XB mixed fixture', exact=True))
    expect(cards).to_have_count(2)
    expect(cards.filter(has_text='月付')).to_contain_text('$10.00')
    expect(cards.filter(has_text='一次性购买')).to_contain_text('$20.00')
    return cards, mixed


def _create_cancel(page, expected_period, expected_amount):
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_text('套餐金额', exact=True).locator('..')).to_contain_text(expected_amount)
    with _response(page, '/api/v1/user/order/save') as created:
        dialog.get_by_role('button', name='确认并创建订单').click()
    assert created.value.ok, created.value.status
    assert created.value.request.post_data_json['period'] == expected_period
    trade_no = created.value.json()['data']
    assert isinstance(trade_no, str) and trade_no
    page.wait_for_url('**/orders?trade_no=' + trade_no)
    expect(page.get_by_text('应付金额', exact=True).locator('..')).to_contain_text(expected_amount)
    page.get_by_role('button', name='取消订单', exact=True).click()
    with _response(page, '/api/v1/user/order/cancel') as cancelled:
        page.get_by_role('dialog').get_by_role('button', name='确认取消', exact=True).click()
    assert cancelled.value.ok
    expect(page.get_by_role('button', name='取消订单', exact=True)).to_have_count(0)
    return trade_no


def exercise_plans_gifts(browser):
    origin = os.environ['XB_TEST_ORIGIN']
    assert origin.startswith('http://127.0.0.1:')
    active = browser.new_context(base_url=origin)
    expired = browser.new_context(base_url=origin)
    # Assert no checkout call occurs, even if UI regresses.
    forbidden = []
    def reject_checkout(route):
        forbidden.append(route.request.url)
        route.abort()
    for context in (active, expired):
        context.route('**/api/v1/user/order/checkout', reject_checkout)
    try:
        page = active.new_page()
        page.set_default_timeout(15000)
        _login(page, 'xb-money-active@example.org')
        _plans(page)
        expect(page.get_by_role('button', name='购买流量重置包 $5.00', exact=True)).to_be_enabled()
        page.get_by_role('button', name='购买流量重置包 $5.00', exact=True).click()
        _create_cancel(page, 'reset_price', '$5.00')

        # A hidden subscription still allows its own reset while active;
        # the same plan on an expired account must never offer that action.
        old = expired.new_page()
        old.set_default_timeout(15000)
        _login(old, 'xb-money-expired@example.org')
        cards, mixed = _plans(old)
        expect(old.get_by_role('button', name='购买流量重置包', exact=False)).to_have_count(0)
        cards.filter(has_text='一次性购买').get_by_role('button', name='选择此套餐', exact=True).click()
        assert mixed['id'] > 0
        _create_cancel(old, 'onetime_price', '$20.00')

        # Real check/redeem call; reward preview is GB and historical award is bytes.
        page.goto('/gift-card')
        code = 'XB-MONEY-GIFT-01'
        page.get_by_label('兑换码').fill(code)
        with _response(page, '/api/v1/user/gift-card/check') as checked:
            page.get_by_role('button', name='查询礼品卡').click()
        assert checked.value.ok
        preview_data = checked.value.json()['data']
        assert preview_data['can_redeem'] is True
        assert preview_data['reward_preview']['balance'] == 1500
        assert preview_data['reward_preview']['transfer_enable'] == 3.0
        preview = page.get_by_role('region', name='礼品卡查询结果')
        expect(preview.get_by_text('账户余额', exact=True).locator('..')).to_contain_text('$15.00')
        expect(preview.get_by_text('流量额度', exact=True).locator('..')).to_contain_text('3 GB')
        preview.get_by_role('button', name='兑换此卡片').click()
        with _response(page, '/api/v1/user/gift-card/redeem') as redeemed:
            page.get_by_role('dialog').get_by_role('button', name='确认兑换', exact=True).click()
        assert redeemed.value.ok
        actual = redeemed.value.json()['data']
        assert actual['rewards']['balance'] == 1500
        assert actual['rewards']['transfer_enable'] == 3 * 1024**3
        assert actual['invite_rewards']['balance'] == 300
        result = page.get_by_role('region', name='兑换结果')
        expect(result.get_by_text('邀请人余额奖励', exact=True).locator('..')).to_contain_text('$3.00')
        page.reload()
        history = page.locator('.gift-history-row').filter(has_text='XB money gift fixture')
        expect(history).to_have_count(1)
        expect(history.get_by_text('活动倍率', exact=True).locator('..')).to_contain_text('1.5×')
        expect(history.get_by_text('邀请人余额奖励', exact=True).locator('..')).to_contain_text('$3.00')
        expect(history).not_to_contain_text(code)

        # Reusing a single-use code must be rejected by the real API,
        # with no new record and no actionable redemption button.
        page.get_by_label('兑换码').fill(code)
        with _response(page, '/api/v1/user/gift-card/check') as reused:
            page.get_by_role('button', name='查询礼品卡').click()
        assert reused.value.status in (400, 422), reused.value.status
        expect(page.get_by_role('alert')).to_contain_text('兑换码不可用')
        expect(page.get_by_role('button', name='兑换此卡片')).to_have_count(0)
        expect(history).to_have_count(1)
        assert not forbidden, 'payment checkout was attempted'
        print('fixture mixed price, hidden reset, expired reset denial, USD, gift preview/redeem/history/reuse rejection passed', flush=True)
    finally:
        active.close()
        expired.close()
