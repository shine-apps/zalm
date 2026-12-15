import { activityIdParamSchema, activityUpdateBodySchema } from '../../../schemas/activity'

/** 编辑活动（admin 后台）；复用组织者端 editActivity 服务（时间/容量校验 + 变更通知）。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const { id } = parseParams(event, activityIdParamSchema)
  const body = await parseBody(event, activityUpdateBodySchema)
  const activity = await editActivity(id, body)
  return ok(activity, '活动已更新')
})
