import { it, expect, vi } from 'vitest'
import { markdownHtml, insertMarkdown } from '../src/domain/markdown'
import { savePayment } from '../src/domain/payment'
import { XboardApi } from '../src/api/client'

it('renders original Markdown with mixed HTML, without rewriting saved source', () => {
  const source =
    '# 标题\n\n**粗体**\n\n- 一\n- 二\n\n|A|B|\n|-|-|\n|1|2|\n\n<!--access start--><p>{{subscribeUrl}}</p><!--access end-->'
  const html = markdownHtml(source)
  expect(html).toContain('<h1>标题</h1>')
  expect(html).toContain('<strong>粗体</strong>')
  expect(html).toContain('<table>')
  expect(html).toContain('<!--access start-->')
  expect(html).toContain('{{subscribeUrl}}')
  expect(source).toContain('# 标题')
})
it('inserts Markdown at the selection and keeps surrounding HTML or template markers', () => {
  const raw = '<!--keep-->文字{{value}}'
  expect(insertMarkdown(raw, 11, 13, 'bold').value).toBe('<!--keep-->**文字**{{value}}')
  expect(insertMarkdown('首尾', 1, 1, 'heading').value).toBe('首\n## 文字\n尾')
  expect(insertMarkdown('一\n二', 0, 3, 'ordered').value).toBe('1. 一\n2. 二')
  expect(markdownHtml('[x](javascript:alert(1))')).not.toContain('href="javascript:')
})
it('saves a gateway replacement to the same channel with the new configuration and verifies it', async () => {
  const config = {
    btcpay_url: 'https://pay.invalid/',
    btcpay_storeId: 'new',
    btcpay_api_key: 'fixture-api',
    btcpay_webhook_key: 'fixture-webhook',
  }
  const before = {
      id: 1,
      uuid: 'fixed-id',
      name: '支付',
      payment: 'EPay',
      enable: true,
      config: { key: 'old', extra: { zero: 0 } },
      handling_fee_fixed: 0,
      handling_fee_percent: 0,
    },
    after = { ...before, payment: 'BTCPay', config: config }
  const json = (data: unknown) => new Response(JSON.stringify({ data }))
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([before]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([after]))
  const api = new XboardApi({ apiOrigin: 'https://preview.invalid', securePath: 'test' }, '', f)
  const saved = await savePayment(api, before, { payment: 'BTCPay' }, after.config)
  expect(saved.uuid).toBe(before.uuid)
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({
    id: 1,
    payment: 'BTCPay',
    config: config,
  })
  expect(JSON.parse(f.mock.calls[1][1].body)).not.toHaveProperty('enable')
})
