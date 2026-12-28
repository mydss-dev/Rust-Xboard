"""Redis admin hot-toggle smoke for an isolated Postgres-only test instance.

Run check_redis_cache(admin) with a signed-in synthetic admin on localhost.
Test prerequisites: REDIS_URL and REDIS_NODES both absent/empty, and set
redis_cache_enable=true, redis_cluster_enable=false in the fixture settings
before opening the page. This produces a real fallback status without connecting
to any Redis server. The test stops unless the API confirms both deployment
modes are unconfigured. It disables the synthetic preference, then verifies
the backend rejects enabling with no address. No production access.
"""
from urllib.parse import urlsplit
from playwright.sync_api import expect


def check_redis_cache(admin):
    assert admin.url.startswith('http://127.0.0.1:')
    path = '/api/v2/fixture/system/redisCache'
    with admin.expect_response(lambda r: urlsplit(r.url).path == path and r.request.method == 'GET') as fetched:
        admin.goto('/fixture/settings')
    assert fetched.value.ok
    before = fetched.value.json()['data']
    assert before['configured'] is False
    assert before['standalone_configured'] is False
    assert before['cluster_configured'] is False
    assert before['state'] == 'fallback' and before['enabled'] is True
    panel = admin.get_by_role('region', name='Redis 缓存', exact=True)
    tabs = admin.get_by_role('tablist', name='设置分类')
    cache_tab = tabs.get_by_role('tab', name='缓存', exact=True)
    site_tab = tabs.get_by_role('tab', name='站点', exact=True)
    expect(site_tab).to_have_attribute('data-state', 'active')
    expect(panel).not_to_be_visible()
    # The cache controls belong to their own tab and must not submit the general settings form.
    cache_tab.click()
    expect(panel.get_by_text('已回退', exact=True)).to_be_visible()
    expect(admin.get_by_role('button', name='保存当前分类', exact=True)).not_to_be_visible()
    site_tab.click()
    expect(panel).not_to_be_visible()
    expect(admin.get_by_role('button', name='保存当前分类', exact=True)).to_be_visible()
    cache_tab.click()
    expect(panel).to_be_visible()
    toggle = panel.get_by_role('switch', name='启用 Redis 缓存')
    cluster = panel.get_by_role('switch', name='Redis Cluster')
    expect(toggle).to_be_checked()
    expect(toggle).to_be_enabled()
    expect(cluster).to_be_disabled()
    writes = []
    def observe(request):
        if urlsplit(request.url).path == path and request.method == 'POST':
            writes.append(request.post_data_json)
    admin.on('request', observe)
    try:
        toggle.click()
        dialog = admin.get_by_role('dialog', name='关闭 Redis 缓存？')
        dialog.get_by_role('button', name='取消').click()
        expect(toggle).to_be_checked()
        assert not writes
        toggle.click()
        with admin.expect_response(lambda r: urlsplit(r.url).path == path and r.request.method == 'POST') as disabled:
            dialog.get_by_role('button', name='确认切换').click()
        assert disabled.value.ok
        assert disabled.value.json()['data']['state'] == 'disabled'
        assert writes == [{'enabled':False}]
        expect(toggle).not_to_be_checked()
        expect(toggle).to_be_disabled()
        expect(panel.get_by_text('未配置', exact=True)).to_be_visible()
        with admin.expect_response(lambda r: urlsplit(r.url).path == path and r.request.method == 'GET') as persisted:
            admin.reload()
        assert persisted.value.json()['data']['enabled'] is False
        expect(panel).not_to_be_visible()
        cache_tab.click()
        expect(toggle).to_be_disabled()
        # Unavailable modes are not clickable; also test the real API rejects
        # attempts to bypass the guard, without any Redis endpoint configured.
        rejected = admin.evaluate("""async path => {
          const token = sessionStorage.getItem('xboard-admin:session:v1');
          const response = await fetch(path, {method:'POST',
            headers: {'Authorization':token,'Content-Type':'application/json'},
            body: JSON.stringify({enabled:true})});
          return {status:response.status, body: await response.json()};
        }""",path)
        assert rejected['status'] == 422 and 'REDIS_URL' in rejected['body']['message']
        with admin.expect_response(lambda r: urlsplit(r.url).path == path and r.request.method == 'GET') as after:
            admin.reload()
        assert after.value.json()['data']['state'] == 'disabled'
        cache_tab.click()
        expect(toggle).not_to_be_checked()
        expect(toggle).to_be_disabled()
        print('fixture Redis fallback status, cancel, close, missing configuration rejection passed',flush=True)
    finally:
        admin.remove_listener('request', observe)
