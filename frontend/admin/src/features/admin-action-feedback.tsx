import { ErrorBox } from '@/components/common'
export function ActionFeedback({
  operation,
  success,
}: {
  operation: { error: unknown; reviewRequired: boolean; verified: boolean }
  success: string
}) {
  return (
    <>
      {operation.error != null && <ErrorBox error={operation.error} />}{' '}
      {operation.reviewRequired && (
        <p className="mt-4 text-sm">
          已停止本窗口重复提交。请先核对实际结果；重新打开窗口不代表此前操作失败。
        </p>
      )}
      {operation.verified && (
        <p role="status" className="mt-4 rounded-md border p-3 text-sm">
          {success}
        </p>
      )}
    </>
  )
}
