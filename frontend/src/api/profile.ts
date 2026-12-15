import { http } from '@/http/alova'

/** 更新当前用户资料（Better Auth 原生端点，成功返回裸 user）。 */
export function updateMyProfile(payload: { name?: string, image?: string }) {
  return http.Post('/auth/update-user', payload, {
    meta: { rawAuth: true },
  })
}

/** 换绑手机号第一步：向新手机号发送短信验证码。 */
export function sendChangePhoneOtp(phoneNumber: string) {
  return http.Post('/auth/phone-number/send-otp', { phoneNumber }, {
    meta: { rawAuth: true },
  })
}

/**
 * 换绑手机号第二步：校验验证码并更新绑定。
 * updatePhoneNumber:true 时 Better Auth 要求登录会话，并自动拒绝已被他人占用的号码。
 */
export function verifyChangePhone(phoneNumber: string, code: string) {
  return http.Post(
    '/auth/phone-number/verify',
    { phoneNumber, code, updatePhoneNumber: true },
    { meta: { rawAuth: true } },
  )
}

/**
 * 将媒体 URL 解析为当前端可访问的地址。
 * - 已是 http(s)/data 地址时原样返回（COS 直传链路全是此类型）。
 * - 相对路径（/xxx）：H5 直接用（经 vite 代理同源），小程序/App 拼后端基址直连。
 */
export function resolveMediaUrl(url?: string | null): string {
  if (!url)
    return ''
  if (/^(?:https?:)?\/\//.test(url) || url.startsWith('data:'))
    return url
  let resolved = url.startsWith('/') ? url : `/${url}`
  // #ifndef H5
  resolved = `${import.meta.env.VITE_SERVER_BASEURL}${resolved}`
  // #endif
  return resolved
}
