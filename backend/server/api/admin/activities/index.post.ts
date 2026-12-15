import { activityCreateBodySchema } from '../../../schemas/activity'

/** 发布活动（admin 后台）；复用组织者端 publishActivity 服务，createdBy 为当前 admin。 */
export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  const body = await parseBody(event, activityCreateBodySchema)
  const activity = await publishActivity(body, admin.id)
  setResponseStatus(event, 201)
  return ok(activity, '活动发布成功')
})
