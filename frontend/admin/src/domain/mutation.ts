import { ApiError } from '@/api/client'
import { ReadbackError } from '@/domain/records'
export class ReviewRequiredError extends Error {
  constructor(public originalError: unknown) {
    super(originalError instanceof Error ? originalError.message : '操作结果尚未核对，请重新查询')
    this.name = 'ReviewRequiredError'
  }
}
export const requiresReview = (error: unknown) =>
  error instanceof ReviewRequiredError ||
  error instanceof ReadbackError ||
  (error instanceof ApiError && error.uncertain)
export async function verifiedMutation<T>(options: {
  write: () => Promise<unknown>
  read: () => Promise<T>
  verify: (saved: T) => void | Promise<void>
}): Promise<T> {
  let acknowledged = false
  try {
    const result = await options.write()
    acknowledged = true
    if (result === false) throw Error('后端返回未确认成功，请重新查询操作结果')
    const saved = await options.read()
    await options.verify(saved)
    return saved
  } catch (error) {
    if (error instanceof ReadbackError) throw error
    if (acknowledged || requiresReview(error)) throw new ReviewRequiredError(error)
    throw error
  }
}
