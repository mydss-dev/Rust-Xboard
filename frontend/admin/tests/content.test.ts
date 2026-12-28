import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  contentDefaults,
  contentPayload,
  contentSummary,
  contentDetail,
  saveContent,
  toggleContent,
  removeContent,
  sortContent,
  readLoginPopupNotice,
  saveLoginPopupNotice,
} from '../src/domain/content'
import { requiresReview } from '../src/domain/mutation'
const json = (data: unknown) => new Response(JSON.stringify({ data })),
  api = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://preview.invalid', securePath: 'test' }, '', f)
const article = {
  id: 9,
  title: 'Article',
  category: 'Guide',
  language: 'zh-CN',
  body: '<!--access start--><p>{{subscribeUrl}}</p><!--access end-->',
  show: false,
  sort: null,
  created_at: 100,
  updated_at: 101,
}
const notice = {
  id: 8,
  title: 'Notice',
  content: '<p data-custom="keep">Hello &amp; world</p>',
  tags: null,
  img_url: null,
  show: false,
  sort: null,
  created_at: 100,
  updated_at: 101,
}
it('defaults new content hidden and omits unsupported popup fields', () => {
  expect(contentDefaults('notice')).toEqual({
    title: '',
    content: '',
    img_url: null,
    tags: [],
    show: false,
  })
  expect(contentDefaults('knowledge').show).toBe(false)
  expect(contentPayload('notice', notice, { title: 'changed', popup: true })).not.toHaveProperty(
    'popup',
  )
  expect(contentPayload('notice', { ...notice, popup: 0 }, { popup: true })).not.toHaveProperty(
    'popup',
  )
})
it('whitelists writes and preserves exact HTML, templates, null tags and non-ASCII values', () => {
  const p = contentPayload('knowledge', article, { title: '中文标题' })
  expect(p.body).toBe(article.body)
  expect(p).not.toHaveProperty('id')
  expect(p).not.toHaveProperty('sort')
  expect(contentPayload('notice', notice, { title: 'New' }).tags).toBeNull()
})
it('validates content, five-character language codes, image schemes and string-array tags', () => {
  for (const body of ['', '   '])
    expect(() => contentPayload('knowledge', article, { body })).toThrow('不能为空')
  expect(() => contentPayload('knowledge', article, { language: 'zh-Hans-CN' })).toThrow('5 个字符')
  for (const img_url of ['javascript:alert(1)', 'https://user:secret@preview.invalid'])
    expect(() => contentPayload('notice', notice, { img_url })).toThrow('HTTP/HTTPS')
  for (const tags of [{ x: 1 }, [false], ['a', 2]])
    expect(() => contentPayload('notice', notice, { tags })).toThrow('字符串数组')
})
it('keeps knowledge summaries identical after detail saves instead of caching body or sort metadata', () => {
  expect(contentSummary(article)).toEqual({
    id: 9,
    title: 'Article',
    category: 'Guide',
    show: false,
    updated_at: 101,
  })
  expect(contentSummary(notice)).not.toHaveProperty('content')
})
it('reads knowledge detail after checking the catalog and verifies its identity', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([contentSummary(article)]))
    .mockResolvedValueOnce(json(article))
  expect((await contentDetail(api(f), 'knowledge', 9)).body).toBe(article.body)
  expect(f.mock.calls[1][0]).toContain('knowledge/fetch?id=9')
  const missing = vi.fn().mockResolvedValueOnce(json([]))
  await expect(contentDetail(api(missing), 'knowledge', 9)).rejects.toThrow('不存在')
  expect(missing).toHaveBeenCalledOnce()
})
it('refuses stale article body even when only a title was changed', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([contentSummary(article)]))
    .mockResolvedValueOnce(json({ ...article, body: 'edited elsewhere' }))
  await expect(saveContent(api(f), 'knowledge', article, { title: 'New' })).rejects.toThrow(
    '其他操作',
  )
  expect(f).toHaveBeenCalledTimes(2)
})
it('saves the complete article with markers and verifies the full detail after writing', async () => {
  const after = { ...article, title: 'Updated' }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([contentSummary(article)]))
    .mockResolvedValueOnce(json(article))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([contentSummary(after)]))
    .mockResolvedValueOnce(json(after))
  expect((await saveContent(api(f), 'knowledge', article, { title: 'Updated' })).body).toBe(
    article.body,
  )
  expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({
    ...contentPayload('knowledge', article, { title: 'Updated' }),
    id: 9,
  })
})
it('creates a hidden notice, retaining null tags and the exact source without unsupported popup', async () => {
  const original = {
      ...contentDefaults('notice'),
      title: 'Notice',
      content: notice.content,
      tags: null,
    },
    f = vi
      .fn()
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([notice]))
  expect((await saveContent(api(f), 'notice', original, {})).show).toBe(false)
  const p = JSON.parse(f.mock.calls[1][1].body)
  expect(p.show).toBe(false)
  expect(p.tags).toBeNull()
  expect(p).not.toHaveProperty('popup')
})
it('does not claim an ambiguous or unacknowledged creation succeeded', async () => {
  const original = {
      ...contentDefaults('notice'),
      title: 'Notice',
      content: notice.content,
      tags: null,
    },
    f = vi
      .fn()
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([notice, { ...notice, id: 10 }]))
  await expect(saveContent(api(f), 'notice', original, {})).rejects.toThrow('唯一确认')
  const negative = vi.fn().mockResolvedValueOnce(json([])).mockResolvedValueOnce(json(false))
  try {
    await saveContent(api(negative), 'notice', original, {})
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(negative).toHaveBeenCalledTimes(2)
})
it('requires review if returned HTML loses subscription markers after save', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([contentSummary(article)]))
    .mockResolvedValueOnce(json(article))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([contentSummary(article)]))
    .mockResolvedValueOnce(json({ ...article, body: '<p>{{subscribeUrl}}</p>' }))
  try {
    await saveContent(api(f), 'knowledge', article, { title: 'Article' })
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
})
it.each(['notice', 'knowledge'] as const)(
  'accepts middleware boundary trimming for %s create and retains interior source markers',
  async (kind) => {
    const body = '\u200b  # 标题\n\n<!--keep--> {{subscribeUrl}}\n  保留内部缩进  \n尾行\n ',
      original = {
        ...contentDefaults(kind),
        title: ' 标题 ',
        ...(kind === 'notice' ? { content: body } : { body, category: ' 新分类 ' }),
      },
      saved = {
        ...original,
        id: 101,
        title: '标题',
        ...(kind === 'notice'
          ? { content: body.replace(/^[\s\u200b]+|\s+$/g, '') }
          : { body: body.replace(/^[\s\u200b]+|\s+$/g, ''), category: '新分类' }),
      }
    const f = vi.fn<typeof fetch>(async (url, options) => {
      if (options?.body) return json(true)
      if (String(url).includes('?id=')) return json(saved)
      return json(f.mock.calls.filter(([, opts]) => opts?.body).length ? [saved] : [])
    })
    expect((await saveContent(api(f), kind, original, {})).title).toBe('标题')
    const sent = JSON.parse(String(f.mock.calls.find(([, options]) => options?.body)![1]!.body))
    expect(sent[kind === 'notice' ? 'content' : 'body']).toBe(body)
    expect(saved[kind === 'notice' ? 'content' : 'body']).toContain('\n  保留内部缩进  \n')
  },
)
it('still rejects changed interior source after boundary normalization', async () => {
  const source = { ...article, body: ' \n<!--keep-->\n  indented\nend\n ' },
    saved = { ...source, body: '<!--keep-->\nindented\nend' }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([contentSummary(source)]))
    .mockResolvedValueOnce(json(source))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([contentSummary(saved)]))
    .mockResolvedValueOnce(json(saved))
  await expect(saveContent(api(f), 'knowledge', source, {})).rejects.toThrow('body')
})
it('uses show as a toggle endpoint and prevents a stale second flip', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([notice]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...notice, show: true }]))
  await toggleContent(api(f), 'notice', contentSummary(notice))
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 8 })
  expect(f.mock.calls[1][0]).toContain('/notice/show')
  const stale = vi.fn().mockResolvedValueOnce(json([{ ...notice, show: true }]))
  await expect(toggleContent(api(stale), 'notice', contentSummary(notice))).rejects.toThrow(
    '已变化',
  )
  expect(stale).toHaveBeenCalledOnce()
})
it('does not retry an interrupted publication', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([notice]))
    .mockRejectedValueOnce(Error('interrupted'))
  try {
    await toggleContent(api(f), 'notice', contentSummary(notice))
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(f).toHaveBeenCalledTimes(2)
})
it('deletes published or hidden content after a fresh check and refuses stale records', async () => {
  const active = vi
    .fn()
    .mockResolvedValueOnce(json([{ ...notice, show: true }]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([]))
  expect(
    await removeContent(api(active), 'notice', { ...contentSummary(notice), show: true }),
  ).toEqual([])
  expect(active).toHaveBeenCalledTimes(3)
  const stale = vi.fn().mockResolvedValueOnce(json([{ ...notice, updated_at: 200 }]))
  await expect(removeContent(api(stale), 'notice', contentSummary(notice))).rejects.toThrow(
    '已变化',
  )
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([notice]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([]))
  expect(await removeContent(api(f), 'notice', contentSummary(notice))).toEqual([])
})
it('sends a complete ids-object sort and refuses duplicates, subsets and stale ordering', async () => {
  const rows = [contentSummary(article), contentSummary({ ...article, id: 10, title: 'Second' })],
    f = vi
      .fn()
      .mockResolvedValueOnce(json(rows))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([...rows].reverse()))
  await sortContent(api(f), 'knowledge', rows, [10, 9])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ ids: [10, 9] })
  for (const ids of [[9], [9, 9]])
    await expect(sortContent(api(vi.fn()), 'knowledge', rows, ids)).rejects.toThrow('完整内容集合')
  const stale = vi.fn().mockResolvedValueOnce(json([...rows].reverse()))
  await expect(sortContent(api(stale), 'knowledge', rows, [10, 9])).rejects.toThrow('已变化')
  expect(stale).toHaveBeenCalledOnce()
})

it('writes only the global login popup setting and verifies the Rust readback', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json({ site: { login_popup_notice_id: -1 } }))
    .mockResolvedValueOnce(json([{ ...notice, show: true }]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json({ site: { login_popup_notice_id: 8 } }))
  expect(await saveLoginPopupNotice(api(f), -1, 8)).toBe(8)
  expect(f.mock.calls[2][0]).toContain('config/save')
  expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ login_popup_notice_id: 8 })
})
it('rejects hidden selections, stale config, malformed config and unverified writes', async () => {
  const hidden = vi
    .fn()
    .mockResolvedValueOnce(json({ site: { login_popup_notice_id: -1 } }))
    .mockResolvedValueOnce(json([notice]))
  await expect(saveLoginPopupNotice(api(hidden), -1, 8)).rejects.toThrow('已发布')
  expect(hidden).toHaveBeenCalledTimes(2)
  await expect(
    readLoginPopupNotice(api(vi.fn().mockResolvedValueOnce(json({ site: {} })))),
  ).rejects.toThrow('格式错误')
  await expect(
    saveLoginPopupNotice(
      api(vi.fn().mockResolvedValueOnce(json({ site: { login_popup_notice_id: 0 } }))),
      -1,
      0,
    ),
  ).rejects.toThrow('已变化')
  const wrong = vi
    .fn()
    .mockResolvedValueOnce(json({ site: { login_popup_notice_id: -1 } }))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json({ site: { login_popup_notice_id: -1 } }))
  await expect(saveLoginPopupNotice(api(wrong), -1, 0)).rejects.toSatisfy(requiresReview)
})
