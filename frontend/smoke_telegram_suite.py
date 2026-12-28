"""Telegram Suite browser acceptance against the existing isolated PostgreSQL fixture.

Seed an archived report with:
INSERT INTO v2_plugin_telegram_suite_report(period_type,period_key,content,created_at)
VALUES('day','1970-01-02','XB fixture archived report',1);
No real bot token, notification, reward, or broadcast is required or sent.
"""
import json
import os
from urllib.parse import urlsplit
from playwright.sync_api import expect


def check_telegram_suite(admin):
    origin = os.environ['XB_TEST_ORIGIN']
    assert origin.startswith('http://127.0.0.1:') and admin.url.startswith(origin + '/')
    prefix = '/api/v2/fixture/system/telegram-suite/'

    def request(path, method=None):
        return admin.expect_response(lambda r: urlsplit(r.url).path == prefix + path and (method is None or r.request.method == method))

    with request('dashboard', 'GET') as dashboard:
        admin.goto('/fixture/telegram-suite')
    assert dashboard.value.ok
    expect(admin.get_by_text('绑定用户', exact=True)).to_be_visible()
    with request('config', 'GET') as config:
        admin.get_by_role('tab', name='配置', exact=True).click()
    assert config.value.ok and len(config.value.json()['data']['items']) == 42
    value = config.value.json()['data']['values']['broadcast_batch_size']
    alternate = 51 if value != 51 else 52
    field = admin.get_by_label('广播每批人数', exact=True)
    expect(field).to_have_value(str(value))
    # Change an inactive batch-size setting, never toggle or send an actual broadcast.
    field.fill(str(alternate))
    with request('config', 'POST') as saved:
        admin.get_by_role('button', name='保存配置', exact=True).click()
    assert saved.value.ok and saved.value.json()['data']['saved'] == ['broadcast_batch_size']
    expect(admin.get_by_role('button', name='保存配置', exact=True)).to_be_disabled()
    admin.get_by_role('tab', name='概览', exact=True).click()
    admin.get_by_role('tab', name='配置', exact=True).click()
    expect(field).to_have_value(str(alternate))
    admin.reload()
    admin.get_by_role('tab', name='配置', exact=True).click()
    expect(field).to_have_value(str(alternate))
    field.fill('')
    admin.get_by_role('button', name='保存配置', exact=True).click()
    admin.get_by_text('广播每批人数：值无效', exact=True).wait_for()
    expect(field).to_have_value('')
    admin.get_by_role('button', name='取消更改', exact=True).click()
    expect(field).to_have_value(str(alternate))
    # Backup format and preview/apply restore of the same benign setting.
    with request('backup','GET') as backup:
        admin.get_by_role('button',name='备份配置',exact=True).click()
    assert backup.value.ok and backup.value.json()['data']['format']=='telegram_suite_config_v1'
    admin.get_by_role('button', name='恢复配置', exact=True).click()
    restore = admin.get_by_role('dialog', name='恢复 Telegram 套件配置')
    raw = json.dumps({'format':'telegram_suite_config_v1','values':{'broadcast_batch_size':value}})
    restore.get_by_label('备份 JSON').fill(raw)
    with request('restore', 'POST') as preview:
        restore.get_by_role('button', name='预览变更', exact=True).click()
    assert preview.value.ok and preview.value.json()['data']['applied'] is False
    restore.get_by_text(f'broadcast_batch_size：{alternate} → {value}',exact=True).wait_for()
    restore.get_by_role('button',name='确认恢复',exact=True).click()
    with request('restore','POST') as restored:
        admin.get_by_role('dialog',name='恢复套件配置？').get_by_role('button',name='确认恢复',exact=True).click()
    assert restored.value.ok and restored.value.json()['data']['applied'] is True
    restore.wait_for(state='hidden')
    expect(field).to_have_value(str(value))
    for label, endpoint in [('投递','delivery'),('审计','audit'),('签到','checkins'),('奖池','jackpots'),('广播','broadcasts'),('报表','reports')]:
        with request(endpoint,'GET') as listed:
            admin.get_by_role('tab',name=label,exact=True).click()
        assert listed.value.ok and isinstance(listed.value.json()['data']['list'],list)
    row=admin.locator('tbody tr').filter(has_text='1970-01-02')
    row.get_by_role('button',name='详情',exact=True).click()
    detail=admin.get_by_role('dialog',name='报表详情')
    expect(detail.get_by_text('XB fixture archived report',exact=True)).to_be_visible()
    detail.get_by_role('button',name='关闭',exact=True).click()
    admin.get_by_role('button',name='清理记录',exact=True).click()
    clean=admin.get_by_role('dialog',name='清理报表记录')
    clean.get_by_label('保留范围').select_option('custom')
    clean.get_by_role('button',name='清理时间：选择日期和时间',exact=True).click()
    picker=admin.get_by_role('dialog',name='清理时间',exact=True)
    picker.get_by_label('日期',exact=True).fill('1970-01-03')
    picker.get_by_label('本地时间',exact=True).fill('00:00')
    picker.get_by_role('button',name='确定',exact=True).click()
    expect(clean.get_by_role('button',name='清理时间：1970-01-03 00:00',exact=True)).to_be_visible()
    with request('cleanup','POST') as matching:
        clean.get_by_role('button',name='预览',exact=True).click()
    assert matching.value.ok and matching.value.json()['data']=={'matched':1,'deleted':0}
    expect(clean.get_by_text('匹配 1 条记录',exact=True)).to_be_visible()
    clean.get_by_role('button',name='确认清理',exact=True).click()
    # Apply rechecks the preview; distinguish dry-run from the actual delete.
    with admin.expect_response(lambda r: urlsplit(r.url).path==prefix+'cleanup' and r.request.post_data_json.get('dry_run') is False) as deleted:
        admin.get_by_role('dialog',name='确认清理报表记录？').get_by_role('button',name='确认删除',exact=True).click()
    assert deleted.value.ok and deleted.value.json()['data']=={'matched':1,'deleted':1}
    clean.wait_for(state='hidden')
    expect(row).to_have_count(0)
    print('Telegram Suite browser: configuration, reload, backup/restore, six logs, report detail and previewed cleanup passed',flush=True)
