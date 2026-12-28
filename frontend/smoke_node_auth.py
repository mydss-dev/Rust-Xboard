"""Node authentication/settings browser acceptance for the isolated XB test server."""
import os
from urllib.parse import urlsplit
from playwright.sync_api import expect


def expect_api(page, path):
    return page.expect_response(lambda response: urlsplit(response.url).path == path)


def check_node_auth_settings(admin):
    """Run only against the ephemeral test origin. Never call against production."""
    origin = os.environ['XB_TEST_ORIGIN']
    assert origin.startswith('http://127.0.0.1:')
    assert admin.url.startswith(origin + '/')
    prefix = '/api/v2/fixture/config/'
    admin.goto('/fixture/settings')
    admin.get_by_role('tab', name='节点通信', exact=True).click()
    dialog = admin.get_by_role('dialog')
    # Reveal and rotation are explicit, never copied into config/fetch or normal settings drafts.
    with expect_api(admin, prefix + 'serverToken/reveal') as original:
        admin.get_by_role('button', name='查看 / 复制', exact=True).click()
    assert original.value.ok
    dialog.get_by_role('button', name='关闭', exact=True).click()
    admin.get_by_role('button', name='重置密钥', exact=True).click()
    with expect_api(admin, prefix + 'serverToken/rotate') as rotated:
        dialog.get_by_role('button', name='确认重置', exact=True).click()
    assert rotated.value.ok
    token = rotated.value.json()['data']['server_token']
    assert len(token) == 32 and token != original.value.json()['data']['server_token']
    expect(dialog.locator('code')).to_have_text(token)
    dialog.get_by_role('button', name='关闭', exact=True).click()
    expect(admin.get_by_label('节点通信密钥', exact=True)).to_have_value('••••••••')
    expect(admin.get_by_text(token, exact=True)).to_have_count(0)
    with expect_api(admin, prefix + 'serverToken/reveal') as revealed:
        admin.get_by_role('button', name='查看 / 复制', exact=True).click()
    assert revealed.value.ok and revealed.value.json()['data']['server_token'] == token
    expect(dialog.locator('code')).to_have_text(token)
    dialog.get_by_role('button', name='关闭', exact=True).click()
    # Protected switch is set only after password reauthentication. Wrong password leaves old state.
    switch = admin.get_by_role('switch', name='强制机器令牌认证', exact=True)
    initial = switch.get_attribute('aria-checked') == 'true'
    switch.click()
    dialog.get_by_label('当前管理员密码', exact=True).fill('wrong-fixture-password')
    with expect_api(admin, prefix + 'nodeAuthRequireMachineToken') as denied:
        dialog.get_by_role('button', name='确认修改', exact=True).click()
    assert denied.value.status == 400
    dialog.get_by_text('管理员密码错误', exact=False).first.wait_for()
    expect(admin.locator('[role="switch"][aria-label="强制机器令牌认证"]')).to_have_attribute('aria-checked', str(initial).lower())
    dialog.get_by_label('当前管理员密码', exact=True).fill(os.environ['XB_TEST_PASSWORD'])
    with expect_api(admin, prefix + 'nodeAuthRequireMachineToken') as changed:
        dialog.get_by_role('button', name='确认修改', exact=True).click()
    assert changed.value.ok and changed.value.json()['data'] == (not initial)
    dialog.wait_for(state='hidden')
    expect(switch).to_have_attribute('aria-checked', str(not initial).lower())
    switch.click()
    dialog.get_by_label('当前管理员密码', exact=True).fill(os.environ['XB_TEST_PASSWORD'])
    with expect_api(admin, prefix + 'nodeAuthRequireMachineToken') as restored:
        dialog.get_by_role('button', name='确认修改', exact=True).click()
    assert restored.value.ok and restored.value.json()['data'] == initial
    dialog.wait_for(state='hidden')
    expect(admin.locator('[role="switch"][aria-label="强制机器令牌认证"]')).to_have_attribute('aria-checked', str(initial).lower())
    # Ordinary settings share config/save; toggling must persist on reopen, then restore.
    toggles = [admin.get_by_role('switch',name=label,exact=True) for label in ('启用快速断开','解析真实客户端 IP')]
    settings = [toggle.get_attribute('aria-checked') for toggle in toggles]
    for toggle in toggles:
        toggle.click()
    with expect_api(admin, prefix + 'save') as saved:
        admin.get_by_role('button', name='保存当前分类', exact=True).click()
    assert saved.value.ok
    expect(admin.get_by_role('button', name='保存当前分类', exact=True)).to_be_disabled()
    admin.reload()
    admin.get_by_role('tab', name='节点通信', exact=True).click()
    for toggle, previous in zip(toggles, settings):
        expect(toggle).to_have_attribute('aria-checked', 'false' if previous == 'true' else 'true')
        toggle.click()
    with expect_api(admin, prefix + 'save') as restored:
        admin.get_by_role('button', name='保存当前分类', exact=True).click()
    assert restored.value.ok
    expect(admin.get_by_role('button', name='保存当前分类', exact=True)).to_be_disabled()
    # Verify the real public gate without sending any email.
    admin.get_by_role('tab', name='安全', exact=True).click()
    mail = admin.get_by_role('switch', name='启用邮箱快捷登录', exact=True)
    previous = mail.get_attribute('aria-checked') == 'true'
    mail.click()
    with expect_api(admin, prefix + 'save') as saved:
        admin.get_by_role('button', name='保存当前分类', exact=True).click()
    assert saved.value.ok
    expect(admin.get_by_role('button', name='保存当前分类', exact=True)).to_be_disabled()
    guest = admin.request.get(origin + '/api/v1/guest/comm/config')
    assert guest.ok and guest.json()['data']['is_login_with_mail_link'] == int(not previous)
    mail.click()
    with expect_api(admin, prefix + 'save') as restored:
        admin.get_by_role('button', name='保存当前分类', exact=True).click()
    assert restored.value.ok
    expect(admin.get_by_role('button', name='保存当前分类', exact=True)).to_be_disabled()
    print('node authentication, masked token reveal and rotation, password rejection, runtime settings and public email gate passed', flush=True)
