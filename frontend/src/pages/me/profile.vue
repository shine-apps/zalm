<script lang="ts" setup>
import type { MediaItem } from '@/api/media'
import type { CropResult } from '@/utils/img-crop'
import { resolveMediaUrl, sendChangePhoneOtp } from '@/api/profile'
import { useDialog } from '@wot-ui/ui'
import { useAuthStore } from '@/store/auth'
import { toLoginPage } from '@/utils/toLoginPage'
import { maskPhoneNumber } from '@/utils/phone'
import { readCroppedImage } from '@/utils/img-crop'

/** img-cropper-popup 组件实例（easycom 运行时解析，需手动声明 expose 契约）。 */
interface ImgCropperPopupInstance {
  open: (src: string, aspectRatio?: string) => Promise<CropResult | null>
}

definePage({
  style: {
    navigationBarTitleText: '个人信息',
  },
})

const auth = useAuthStore()

const PHONE_RE = /^1[3-9]\d{9}$/
function normalizePhone(input: string): string {
  return input.replaceAll(/[\s()-]/g, '').replace(/^\+?86/, '')
}

const avatarUrl = computed(() =>
  resolveMediaUrl(auth.user?.image) || '/static/images/default-avatar.png',
)
const phoneText = computed(() => maskPhoneNumber(auth.user?.phoneNumber))

onShow(() => {
  if (!auth.isLoggedIn)
    toLoginPage({ mode: 'reLaunch' })
})

// —— 头像 ——
const savingAvatar = ref(false)

// #ifndef MP-WEIXIN
// 复用通用媒体上传组件，直传 COS 后写入 image
const avatarUploader = ref<{ trigger: () => void, reset: () => void } | null>(null)

function chooseAvatar() {
  if (savingAvatar.value)
    return
  avatarUploader.value?.trigger()
}

async function onAvatarChange(items: MediaItem[]) {
  const file = items[0]
  if (!file || file.status !== 'done')
    return
  savingAvatar.value = true
  uni.showLoading({ title: '保存中', mask: true })
  try {
    await auth.setAvatar(file.url)
    uni.showToast({ title: '头像已更新', icon: 'success' })
  }
  catch {
    // 错误提示已由响应拦截器统一弹出
  }
  finally {
    savingAvatar.value = false
    uni.hideLoading()
    avatarUploader.value?.reset()
  }
}
// #endif

// #ifdef MP-WEIXIN
/** 微信「选择头像」按钮回调：拿到临时路径后先裁剪再上传。 */
const wxCropperRef = ref<ImgCropperPopupInstance | null>(null)

async function onChooseWxAvatar(event: { detail: { avatarUrl?: string } }) {
  const path = event.detail?.avatarUrl
  if (!path || savingAvatar.value)
    return
  try {
    // 1:1 裁剪 + wd-img-cropper 内置 jpg 压缩（quality=0.9, export-scale=2, ~2000px 输出）
    const cropped = await wxCropperRef.value?.open(path, '1:1')
    if (!cropped)
      return
    const { path: croppedPath } = await readCroppedImage(cropped)
    if (!croppedPath)
      return
    await doSaveWxAvatar(croppedPath)
  }
  catch (err) {
    uni.showToast({
      title: err instanceof Error ? err.message : '头像处理失败',
      icon: 'none',
    })
  }
}

async function doSaveWxAvatar(filePath: string) {
  savingAvatar.value = true
  uni.showLoading({ title: '保存中', mask: true })
  try {
    await auth.updateAvatar(filePath)
    uni.showToast({ title: '头像已更新', icon: 'success' })
  }
  catch {
    // 错误提示已由响应拦截器统一弹出
  }
  finally {
    savingAvatar.value = false
    uni.hideLoading()
  }
}
// #endif

// —— 昵称 ——
const dialog = useDialog()

async function editName() {
  const result = await dialog.prompt({
    title: '修改昵称',
    inputValue: auth.user?.name ?? '',
    inputProps: {
      maxlength: 20,
      placeholder: '请输入昵称（1-20 字）',
      showWordLimit: false,
      clearable: true,
      type: 'nickname',
    },
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    showCancelButton: true,
    closeOnClickModal: true,
    beforeConfirm: (rawValue) => {
      const name = String(rawValue ?? '').trim()
      if (!name) {
        uni.showToast({ title: '昵称不能为空', icon: 'none' })
        return false
      }
      if (name.length > 20) {
        uni.showToast({ title: '昵称不能超过 20 字', icon: 'none' })
        return false
      }
      if (name === auth.user?.name) {
        // 静默拒绝，不弹 toast
        return false
      }
      return true
    },
  })

  if (result.action !== 'confirm')
    return
  const name = String(result.value ?? '').trim()
  if (!name)
    return
  void doUpdateName(name)
}

async function doUpdateName(name: string) {
  try {
    await auth.updateName(name)
    uni.showToast({ title: '昵称已更新', icon: 'success' })
  }
  catch {
    // 错误提示已由响应拦截器统一弹出
  }
}

// —— 手机号换绑 ——
const editingPhone = ref(false)
const phoneModalVisible = ref(false)
const newPhone = ref('')
const phoneCode = ref('')
const sendingOtp = ref(false)
const submittingPhone = ref(false)
const countdown = ref(0)
let countdownTimer: ReturnType<typeof setInterval> | null = null

onUnmounted(() => {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
})

function startCountdown() {
  countdown.value = 60
  if (countdownTimer)
    clearInterval(countdownTimer)
  countdownTimer = setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0 && countdownTimer) {
      clearInterval(countdownTimer)
      countdownTimer = null
    }
  }, 1000)
}

function openPhoneModal() {
  editingPhone.value = true
  nextTick(() => {
    phoneModalVisible.value = true
  })
}

function closePhoneModal() {
  // 提交中不允许误关
  if (submittingPhone.value)
    return
  phoneModalVisible.value = false
  setTimeout(() => {
    editingPhone.value = false
  }, 200)
}

async function handleSendOtp() {
  if (sendingOtp.value || countdown.value > 0)
    return
  const normalized = normalizePhone(newPhone.value)
  if (!PHONE_RE.test(normalized)) {
    uni.showToast({ title: '请输入正确的手机号', icon: 'none' })
    return
  }
  if (`+86${normalized}` === auth.user?.phoneNumber) {
    uni.showToast({ title: '新手机号与当前一致', icon: 'none' })
    return
  }
  newPhone.value = normalized
  sendingOtp.value = true
  try {
    await sendChangePhoneOtp(`+86${normalized}`)
    uni.showToast({ title: '验证码已发送', icon: 'none' })
    startCountdown()
  }
  catch {
    // 错误提示已由响应拦截器统一弹出
  }
  finally {
    sendingOtp.value = false
  }
}

async function handleConfirmPhone() {
  if (submittingPhone.value)
    return
  const normalized = normalizePhone(newPhone.value)
  if (!PHONE_RE.test(normalized)) {
    uni.showToast({ title: '请输入正确的手机号', icon: 'none' })
    return
  }
  if (!/^\d{4,6}$/.test(phoneCode.value.trim())) {
    uni.showToast({ title: '请输入验证码', icon: 'none' })
    return
  }
  submittingPhone.value = true
  try {
    await auth.changePhone(`+86${normalized}`, phoneCode.value.trim())
    uni.showToast({ title: '手机号已更新', icon: 'success' })
    phoneModalVisible.value = false
    editingPhone.value = false
    newPhone.value = ''
    phoneCode.value = ''
  }
  catch {
    // 错误提示已由响应拦截器统一弹出
  }
  finally {
    submittingPhone.value = false
  }
}
</script>

<template>
  <view class="min-h-screen bg-page px-3 pt-3">
    <block v-if="auth.user">
      <!-- 头像 -->
      <!-- #ifdef MP-WEIXIN -->
      <!-- 微信原生头像选择：拿到临时路径后先 1:1 裁剪压缩，再上传后端 -->
      <button
        class="avatar-btn flex items-center rounded-3 bg-card px-4 py-4 shadow-sm"
        hover-class="bg-hover"
        open-type="chooseAvatar"
        @chooseavatar="onChooseWxAvatar"
      >
        <text class="text-4 text-sub">头像</text>
        <image
          :src="avatarUrl"
          class="ml-auto h-14 w-14 rounded-full bg-hover"
        />
        <view class="i-carbon-chevron-right ml-2 text-4 text-muted" />
      </button>
      <img-cropper-popup ref="wxCropperRef" />
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <view
        class="flex items-center rounded-3 bg-card px-4 py-4 shadow-sm"
        hover-class="bg-hover"
        @click="chooseAvatar"
      >
        <text class="text-4 text-sub">头像</text>
        <image
          :src="avatarUrl"
          class="ml-auto h-14 w-14 rounded-full bg-hover"
        />
        <view class="i-carbon-chevron-right ml-2 text-4 text-muted" />
      </view>
      <!-- 通用媒体上传组件：裸模式，仅复用其选择/直传/登记能力；上传前先按 1:1 裁剪 -->
      <media-uploader
        ref="avatarUploader"
        type="image"
        scope="avatar"
        bare
        crop-aspect="1:1"
        @change="onAvatarChange"
      />
      <!-- #endif -->

      <!-- 基础资料 -->
      <view class="mt-3 overflow-hidden rounded-3 bg-card shadow-sm">
        <view
          class="flex items-center px-4 py-3.5"
          hover-class="bg-hover"
          @click="editName"
        >
          <text class="text-4 text-sub">昵称</text>
          <text class="ml-auto block max-w-55 truncate text-4 text-muted">
            {{ auth.user.name }}
          </text>
          <view class="i-carbon-chevron-right ml-2 text-4 text-muted" />
        </view>

        <view
          class="flex items-center border-t border-line px-4 py-3.5"
          hover-class="bg-hover"
          @click="openPhoneModal"
        >
          <text class="text-4 text-sub">手机号</text>
          <text class="ml-auto text-4 text-muted">
            {{ phoneText || '未绑定' }}
          </text>
          <view
            class="i-carbon-chevron-right ml-2 text-4 text-muted transition-transform"
            :class="editingPhone ? 'rotate-90' : ''"
          />
        </view>

        <view class="flex items-center border-t border-line px-4 py-3.5">
          <text class="text-4 text-sub">邮箱</text>
          <text class="ml-auto block max-w-55 truncate text-4 text-muted">
            {{ auth.user.email || '—' }}
          </text>
        </view>
      </view>

      <!-- 换绑手机号弹窗 -->
      <view
        v-if="editingPhone"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-8 transition-opacity duration-200"
        :class="phoneModalVisible ? 'opacity-100' : 'opacity-0'"
        @click="closePhoneModal"
        @touchmove.stop.prevent
      >
        <view
          class="w-full rounded-3 bg-card p-4 shadow-lg transition-all duration-200"
          :class="phoneModalVisible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'"
          @click.stop
        >
          <view class="mb-3 flex items-center">
            <text class="text-4 text-ink font-medium">更换手机号</text>
            <view
              class="i-carbon-close ml-auto p-1 text-4 text-muted"
              @click="closePhoneModal"
            />
          </view>
          <view class="mb-3 h-11 flex items-center overflow-hidden border border-line-strong rounded-2 border-solid bg-card">
            <view class="h-full flex items-center border-r border-line-strong bg-hover px-3 text-4 text-sub">
              +86
            </view>
            <input
              v-model="newPhone"
              type="number"
              :maxlength="11"
              placeholder="请输入新手机号"
              class="h-full flex-1 px-3 text-4"
            >
          </view>
          <view class="mb-4 flex items-center gap-3">
            <input
              v-model="phoneCode"
              type="number"
              :maxlength="6"
              placeholder="请输入验证码"
              class="h-11 flex-1 border border-line-strong rounded-2 border-solid px-3 text-4"
            >
            <button
              :disabled="countdown > 0 || sendingOtp"
              class="h-11 shrink-0 rounded-2 px-3 text-4"
              :class="countdown > 0 || sendingOtp ? 'bg-hover text-muted' : 'bg-primary-soft text-primary-soft-text'"
              @click="handleSendOtp"
            >
              {{ countdown > 0 ? `${countdown}s 后重发` : '获取验证码' }}
            </button>
          </view>
          <button
            :loading="submittingPhone"
            class="h-11 w-full rounded-2 bg-primary text-4 text-white"
            @click="handleConfirmPhone"
          >
            确认绑定
          </button>
        </view>
      </view>
    </block>

    <!-- wot-dialog 本地挂载：页面 setup 里的 useDialog() 先 provide，
         模板里的子组件 <wd-dialog /> 后 inject，时序天然匹配，不需要全局布局层挂。 -->
    <wd-dialog />
  </view>
</template>

<style scoped>
/* #ifdef MP-WEIXIN */
/* 清除 button 默认样式，使「选择头像」按钮与普通资料行外观一致 */
.avatar-btn {
  width: 100%;
  margin: 0;
  font-size: inherit;
  line-height: inherit;
  text-align: left;
  border: none;
}

.avatar-btn::after {
  border: none;
}
/* #endif */
</style>
