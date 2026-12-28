import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  ticketQuery,
  ticketSummary,
  ticketRecord,
  ticketList,
  ticketDetail,
  ticketActor,
  replyTicket,
  closeTicket,
  matchingReply,
  type TicketFilters,
} from '../src/domain/ticket'
import { requiresReview } from '../src/domain/mutation'
const api = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'test' }, '', f),
  json = (data: unknown) => new Response(JSON.stringify({ data })),
  filters: TicketFilters = {
    current: 1,
    pageSize: 20,
    status: 'all',
    reply: 'all',
    keyword: '',
  }
const raw = {
    id: 5,
    user_id: 12,
    subject: '中文工单',
    level: 1,
    status: 0,
    reply_status: 0,
    last_reply_user_id: 12,
    updated_at: 100,
    user: {
      id: 12,
      email: 'owner@preview.invalid',
      token: 'must-not-cache',
      subscribe_url: 'must-not-cache',
    },
    messages: [
      {
        id: 8,
        ticket_id: 5,
        user_id: 12,
        message: '<b>plain</b>\n原文',
        created_at: 100,
        updated_at: 100,
        is_from_user: true,
        is_from_admin: false,
        user: { token: 'must-not-cache' },
      },
    ],
  },
  record = ticketRecord(raw),
  response = '  精确回复\n第二行  ',
  after = {
    ...raw,
    reply_status: 1,
    last_reply_user_id: 99,
    updated_at: 101,
    messages: [
      ...raw.messages,
      {
        id: 9,
        ticket_id: 5,
        user_id: 99,
        message: response,
        created_at: 101,
        updated_at: 101,
        is_from_user: false,
        is_from_admin: true,
        user: { token: 'must-not-cache' },
      },
    ],
  }
it('sends one trimmed subject-or-email keyword and exact status filters', () => {
  expect(
    ticketQuery({
      ...filters,
      status: '0',
      reply: '0',
      keyword: ' OWNER@PREVIEW.INVALID ',
    }),
  ).toEqual({
    current: 1,
    pageSize: 20,
    status: 0,
    reply_status: [0],
    keyword: 'OWNER@PREVIEW.INVALID',
  })
  expect(ticketQuery(filters)).not.toHaveProperty('status')
  expect(() => ticketQuery({ ...filters, keyword: 'x'.repeat(255) })).toThrow('搜索关键词')
  expect(() => ticketQuery({ ...filters, current: 0 })).toThrow('分页')
})
it.each(['0', '1', '2'] as const)(
  'combines exact priority %s with the unified keyword and status filters',
  (level) => {
    expect(ticketQuery({ ...filters, status: '0', level, keyword: '主题' })).toMatchObject({
      status: 0,
      keyword: '主题',
      filter: [{ id: 'level', value: [Number(level)] }],
    })
    expect(ticketQuery({ ...filters, level: 'all' })).not.toHaveProperty('filter')
    expect(() => ticketQuery({ ...filters, level: '3' as never })).toThrow('优先级')
  },
)
it('strips embedded account credentials and conversation data from cached summaries', () => {
  const summary = ticketSummary(raw)
  expect(summary).not.toHaveProperty('messages')
  expect(summary.user).toEqual({ id: 12, email: 'owner@preview.invalid' })
  expect(JSON.stringify(record)).not.toContain('must-not-cache')
  expect((record.messages as any[])[0].message).toBe('<b>plain</b>\n原文')
})
it('parses the actual total/data pagination envelope without inventing a zero total', async () => {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { total: 1, data: [raw] } })))
  expect(await ticketList(api(f), filters)).toEqual({
    data: [ticketSummary(raw)],
    total: 1,
    current_page: 1,
    per_page: 20,
    last_page: 1,
  })
  await expect(ticketList(api(vi.fn().mockResolvedValue(json([]))), filters)).rejects.toThrow(
    '总数',
  )
})
it('classifies POST list/detail failures as read-only and validates detail identity', async () => {
  const f = vi.fn().mockRejectedValue(Error('offline'))
  try {
    await ticketList(api(f), filters)
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(false)
  }
  try {
    await ticketDetail(api(f), 5)
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(false)
  }
  await expect(
    ticketDetail(api(vi.fn().mockResolvedValue(json({ ...raw, id: 6, messages: [] }))), 5),
  ).rejects.toThrow('身份不匹配')
})
it('rejects messages belonging to another ticket and duplicate message ids', () => {
  expect(() => ticketRecord({ ...raw, messages: [{ ...raw.messages[0], ticket_id: 6 }] })).toThrow(
    '归属',
  )
  expect(() => ticketRecord({ ...raw, messages: [raw.messages[0], raw.messages[0]] })).toThrow(
    'ID 重复',
  )
})
it('resolves current actor by authenticated email because user info omits id', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json({ email: 'admin@preview.invalid', uuid: 'same' }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: {
          data: [{ id: 99, email: 'admin@preview.invalid', uuid: 'same', token: 'unused' }],
          total: 1,
          current_page: 1,
          per_page: 10,
          last_page: 1,
        } }),
      ),
    )
  expect(await ticketActor(api(f))).toBe(99)
  expect(JSON.parse(f.mock.calls[1][1].body).filter).toEqual([
    { id: 'email', value: 'eq:admin@preview.invalid' },
  ])
  const g = vi
    .fn()
    .mockResolvedValueOnce(json({ email: 'admin@preview.invalid' }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: { data: [], total: 0, current_page: 1, per_page: 10, last_page: 1 } }),
      ),
    )
  await expect(ticketActor(api(g))).rejects.toThrow('唯一确认')
})
it('sends exact whitespace and unicode once, verifies new message ID/author and reply flags', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(raw))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json(after))
  const saved = await replyTicket(api(f), record, 99, response)
  expect((saved.messages as any[])[1].message).toBe(response)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 5, message: response })
  expect(f).toHaveBeenCalledTimes(3)
})
it('refuses whitespace-only replies without even reading or writing', async () => {
  const f = vi.fn()
  await expect(replyTicket(api(f), record, 99, ' \n ')).rejects.toThrow('不能为空')
  expect(f).not.toHaveBeenCalled()
})
it('accepts boundary trimming by the real middleware without altering the sent reply or interior text', async () => {
  const saved = {
    ...after,
    messages: [raw.messages[0], { ...after.messages[1], message: response.trim() }],
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(raw))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json(saved))
  expect((await replyTicket(api(f), record, 99, response)).messages).toHaveLength(2)
  expect(JSON.parse(f.mock.calls[1][1].body).message).toBe(response)
  expect(matchingReply(record, ticketRecord(saved), 99, response)).toHaveLength(1)
  expect(matchingReply(record, ticketRecord(saved), 98, response)).toHaveLength(0)
  expect(matchingReply(record, ticketRecord(saved), 99, '精确回复 第二行')).toHaveLength(0)
})
it('rejects middleware-empty invisible replies before sending', async () => {
  const f = vi.fn()
  await expect(replyTicket(api(f), record, 99, '\u200b\u0000\u3000')).rejects.toThrow('不能为空')
  expect(f).not.toHaveBeenCalled()
})
it('allows admin replies to closed tickets without reopening them, matching the original UI', async () => {
  const closed = ticketRecord({ ...raw, status: 1 }),
    f = vi
      .fn()
      .mockResolvedValueOnce(json({ ...raw, status: 1 }))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json({ ...after, status: 1 }))
  expect((await replyTicket(api(f), closed, 99, response)).status).toBe(1)
  expect(f).toHaveBeenCalledTimes(3)
})
it('blocks stale dialogue before writing even when updated_at has not changed', async () => {
  const fresh = {
      ...raw,
      messages: [...raw.messages, { ...raw.messages[0], id: 10, message: '新消息' }],
    },
    f = vi.fn().mockResolvedValue(json(fresh))
  await expect(replyTicket(api(f), record, 99, response)).rejects.toThrow('对话已变化')
  expect(f).toHaveBeenCalledOnce()
})
it('does not accept an old identical message as evidence of a new reply', async () => {
  const original = ticketRecord({
      ...raw,
      messages: [{ ...raw.messages[0], user_id: 99, message: response }],
    }),
    f = vi
      .fn()
      .mockResolvedValueOnce(json({ ...raw, messages: original.messages }))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(
        json({ ...raw, reply_status: 1, last_reply_user_id: 99, messages: original.messages }),
      )
  await expect(replyTicket(api(f), original, 99, response)).rejects.toThrow('回复消息')
})
it('requires review for an acknowledged reply with wrong author, duplicate copies or missing status update', async () => {
  for (const saved of [
    { ...after, messages: [raw.messages[0], { ...after.messages[1], user_id: 98 }] },
    { ...after, messages: [...after.messages, { ...after.messages[1], id: 10 }] },
    { ...after, reply_status: 0 },
  ]) {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(raw))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json(saved))
    try {
      await replyTicket(api(f), record, 99, response)
      expect.fail()
    } catch (e) {
      expect(requiresReview(e)).toBe(true)
    }
    expect(f).toHaveBeenCalledTimes(3)
  }
})
it('honors backend user-role semantics when the current admin is also the ticket owner', async () => {
  const same = {
      ...after,
      reply_status: 0,
      last_reply_user_id: 12,
      messages: [raw.messages[0], { ...after.messages[1], user_id: 12 }],
    },
    f = vi
      .fn()
      .mockResolvedValueOnce(json(raw))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json(same))
  expect((await replyTicket(api(f), record, 12, response)).reply_status).toBe(0)
})
it('does not automatically retry a reply interrupted after the request was sent', async () => {
  const f = vi.fn().mockResolvedValueOnce(json(raw)).mockRejectedValueOnce(Error('network'))
  try {
    await replyTicket(api(f), record, 99, response)
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(f).toHaveBeenCalledTimes(2)
})
it('closes an open ticket and confirms conversation and reply metadata were preserved', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(raw))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json({ ...raw, status: 1, updated_at: 101 }))
  expect((await closeTicket(api(f), record)).status).toBe(1)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 5 })
})
it('does not claim closure succeeded if concurrent messages were appended during the write', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(raw))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json({ ...after, status: 1 }))
  await expect(closeTicket(api(f), record)).rejects.toThrow('关闭状态或对话')
})

it('preserves uploaded images and verifies the actual reply attachment and mail result', async () => {
  const url = '/uploads/ticket/' + 'a'.repeat(32) + '.jpg'
  const saved = { ...after, messages: [raw.messages[0], { ...after.messages[1], images: [url] }] }
  for (const mail_sent of [true, false, null]) {
    const f = vi.fn().mockResolvedValueOnce(json(raw)).mockResolvedValueOnce(json({mail_sent})).mockResolvedValueOnce(json(saved))
    const result = await replyTicket(api(f), record, 99, response, [url])
    expect(result.mail_sent).toBe(mail_sent)
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({id: 5, message:response, images:[url]})
    expect((result.messages as any[])[1].images).toEqual([url])
  }
  const f = vi.fn().mockResolvedValueOnce(json(raw)).mockResolvedValueOnce(json({mail_sent:true})).mockResolvedValueOnce(json(after))
  await expect(replyTicket(api(f), record, 99, response, [url])).rejects.toThrow()
})
