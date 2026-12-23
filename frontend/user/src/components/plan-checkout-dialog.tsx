import { useRef, useState } from 'react'
import { ChevronDown, Check, TicketPercent } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { checkCoupon } from '@/lib/api/services/user'
import type { Plan } from '@/lib/api/types'
import { formatCurrency } from '@/lib/format'
import { couponDiscount } from '@/lib/coupon-discount'

export function PlanCheckoutDialog({ plan, period, periodLabel, onClose, onConfirm }: {
  plan: Plan
  period: keyof Pick<Plan, 'month_price' | 'quarter_price' | 'half_year_price' | 'year_price' | 'two_year_price' | 'three_year_price' | 'onetime_price' | 'reset_price'>
  periodLabel: string
  onClose: () => void
  onConfirm: (coupon: string) => Promise<void>
}) {
  const amount = plan[period] ?? 0
  const [couponOpen, setCouponOpen] = useState(false)
  const [code, setCode] = useState('')
  const [applied, setApplied] = useState<{ code: string; name: string; discount: number } | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  const actionPending = useRef(false)
  const busy = checking || saving
  const unapplied = !!code.trim() && applied?.code !== code.trim()

  async function applyCoupon() {
    if (actionPending.current || !code.trim()) return
    actionPending.current = true
    setChecking(true)
    setError('')
    setApplied(null)
    try {
      const coupon = await checkCoupon({ code: code.trim(), plan_id: plan.id, period })
      setApplied({ code: code.trim(), name: coupon.name || '优惠券', discount: couponDiscount(coupon, amount) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '优惠券无效或不适用于当前套餐')
    } finally {
      actionPending.current = false
      setChecking(false)
    }
  }

  async function confirm() {
    if (actionPending.current || unapplied) return
    actionPending.current = true
    setSaving(true)
    setError('')
    try {
      // Recheck before creating an order so expired or edited coupons cannot use a stale preview.
      if (applied) {
        const current = await checkCoupon({ code: applied.code, plan_id: plan.id, period })
        const discount = couponDiscount(current, amount)
        if (discount !== applied.discount) {
          setApplied({ ...applied, name: current.name || '优惠券', discount })
          setError('优惠金额已更新，请核对后再次确认')
          return
        }
      }
      await onConfirm(applied?.code ?? '')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '创建订单失败，请重试')
    } finally {
      actionPending.current = false
      setSaving(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !actionPending.current) onClose() }}>
    <DialogContent className='plan-checkout-dialog' showCloseButton={!busy}>
      <header className='plan-checkout-header'>
        <DialogTitle>确认订单</DialogTitle>
        <DialogDescription className='sr-only'>核对套餐、购买周期和优惠金额后创建订单</DialogDescription>
      </header>
      <div className='plan-checkout-body'>
        <div className='plan-checkout-plan'><span>所选套餐</span><h2>{plan.name}</h2><p>{periodLabel}</p></div>
        <div className='plan-checkout-coupon'>
          <button type='button' className='plan-coupon-toggle' aria-expanded={couponOpen} aria-controls='checkout-coupon-field' disabled={busy} onClick={() => setCouponOpen(!couponOpen)}><TicketPercent className='size-4'/><span>{applied ? applied.name + '已应用' : '使用优惠券'}</span>{applied ? <Check className='size-4'/> : <ChevronDown className='size-4'/>}</button>
          {couponOpen && <div id='checkout-coupon-field'>
            <label htmlFor='checkout-coupon-code' className='sr-only'>优惠券码</label>
            <div className='plan-coupon-input'><Input id='checkout-coupon-code' name='coupon_code' autoComplete='off' maxLength={128} placeholder='输入优惠券码' value={code} disabled={busy} aria-describedby={error ? 'checkout-error' : undefined} onChange={event => { setCode(event.target.value); setApplied(null); setError('') }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void applyCoupon() } }}/><Button variant='outline' disabled={busy || !code.trim() || !unapplied} onClick={() => void applyCoupon()}>{checking ? '校验中…' : applied ? '已应用' : '应用'}</Button></div>
          </div>}
        </div>
        <dl className='plan-checkout-totals'>
          <div><dt>套餐金额</dt><dd>{formatCurrency(amount)}</dd></div>
          {applied && <div className='plan-checkout-discount'><dt>优惠减免</dt><dd>−{formatCurrency(applied.discount)}</dd></div>}
          <div className='plan-checkout-total'><dt>预计合计</dt><dd>{formatCurrency(amount - (applied?.discount ?? 0))}</dd></div>
        </dl>
        {error && <p id='checkout-error' className='plan-checkout-error' role='alert'>{error}</p>}
      </div>
      <footer className='plan-checkout-footer'><Button variant='outline' disabled={busy} onClick={onClose}>返回选择</Button><Button disabled={busy || unapplied} onClick={() => void confirm()}>{saving ? '创建中…' : '确认并创建订单'}</Button></footer>
    </DialogContent>
  </Dialog>
}
