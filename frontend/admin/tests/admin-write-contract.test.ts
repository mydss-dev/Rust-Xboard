import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { giftConfigFields } from '../src/domain/gift-form-fields'
import { giftTemplatePayload, newGiftTemplate } from '../src/domain/gift'
import { saveMachine } from '../src/domain/machine'
import { newPlan, savePlan } from '../src/domain/plan'
import { saveResource } from '../src/domain/resource'

const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (fetch: typeof globalThis.fetch) =>
  new XboardApi({ apiOrigin: 'https://example.invalid', securePath: 'test' }, '', fetch)

it.each(['example.test', 'different.test'])('checks the actual route write after AJAX trimming (%s)', async (domain) => {
  const contract = { path: 'server/route/fetch', save: 'server/route/save' }
  const input = { remarks: ' fixture ', action: 'dns', match: [' example.test '], action_value: ' 1.1.1.1 ' }
  const saved = { ...input, id: 1, remarks: 'fixture', match: [domain], action_value: '1.1.1.1' }
  const fetch = vi.fn().mockResolvedValueOnce(json([])).mockResolvedValueOnce(json(true)).mockResolvedValueOnce(json([saved]))
  const result = saveResource(api(fetch), contract, {}, input)
  if (domain === 'example.test') await expect(result).resolves.toEqual(saved)
  else await expect(result).rejects.toThrow('match')
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('accepts trimmed machine notes but not altered notes', async () => {
  const input = { name: 'fixture', notes: ' multi\nline ', is_active: true }
  const receipt = { id: 1 }
  const fetch = (notes: string) => vi.fn()
    .mockResolvedValueOnce(json(receipt))
    .mockResolvedValueOnce(json([{ ...input, ...receipt, notes }]))
  await expect(saveMachine(api(fetch('multi\nline')), input, {})).resolves.toMatchObject(receipt)
  await expect(saveMachine(api(fetch('other')), input, {})).rejects.toThrow('notes')
})

it('accepts trimmed plan descriptions and tags without relaxing numeric checks', async () => {
  const input = { ...newPlan(), name: 'plan', transfer_enable: 4, content: ' test ', tags: [' tag '] }
  const fetch = (transfer_enable: number) => vi.fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...input, id: 1, content: 'test', tags: ['tag'], transfer_enable }]))
  await expect(savePlan(api(fetch(4)), input, {})).resolves.toMatchObject({ id: 1 })
  await expect(savePlan(api(fetch(8)), input, {})).rejects.toThrow('transfer_enable')
})

it('shows a required plan selection only for plan gift cards and rejects a missing plan in Chinese', () => {
  const plans = [{ id: 3, name: 'Fixture plan' }]
  const planField = (type: number) => giftConfigFields(plans, false, type).rewards.find((field) => field.key === 'plan_id')
  expect(planField(2)).toMatchObject({ required: true, options: [['', '请选择套餐'], ['3', 'Fixture plan']] })
  expect(planField(1)?.options?.[0]).toEqual(['', '不奖励套餐'])
  expect(() => giftTemplatePayload(newGiftTemplate(), { type: 2, name: 'fixture' })).toThrow('请选择奖励套餐')
  expect(giftTemplatePayload(newGiftTemplate(), { type: 2, name: 'fixture', rewards: { plan_id: 3 } })).toMatchObject({ rewards: { plan_id: 3 } })
})
