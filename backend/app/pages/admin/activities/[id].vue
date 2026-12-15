<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui'

interface ActivityDetail {
  id: string
  title: string
  description: string
  coverUrl: string | null
  categories: string[]
  location: { name: string, address: string, latitude: number | null, longitude: number | null }
  startTime: string
  endTime: string
  registerDeadline: string | null
  capacity: number | null
  points: number
  status: 'published' | 'cancelled'
  state: 'upcoming' | 'ongoing' | 'ended' | 'cancelled'
  registeredCount: number
  checkedInCount: number
  remaining: number | null
}
interface RegistrationRow {
  id: string
  userId: string
  userName: string
  userPhone: string | null
  userImage: string | null
  status: 'registered' | 'cancelled' | 'checked_in'
  checkInAt: string | null
  checkInMethod: 'scan' | 'manual' | null
  createdAt: string
}
interface DetailResponse { code: 'OK', data: ActivityDetail }
interface ListResponse {
  code: 'OK'
  data: RegistrationRow[]
  pagination: { page: number, pageSize: number, total: number, totalPages: number }
  stats: { registeredCount: number, checkedInCount: number, capacity: number | null, remaining: number | null }
}

const route = useRoute()
const toast = useToast()
const activityId = String(route.params.id)

const activity = ref<ActivityDetail | null>(null)
const rows = ref<RegistrationRow[]>([])
const total = ref(0)
const stats = ref({ registeredCount: 0, checkedInCount: 0, capacity: null as number | null, remaining: null as number | null })
const page = ref(1)
const pageSize = 20
const loading = ref(false)
const checkInUserId = ref<string | null>(null)
const checkInOpen = ref(false)
const checkInTarget = ref<RegistrationRow | null>(null)

async function loadActivity() {
  try {
    const res = await $fetch<DetailResponse>(`/api/admin/activities/${activityId}`, {
      credentials: 'include'
    })
    activity.value = res.data
  } catch (err) {
    toast.add({ title: apiErrorMessage(err, '加载活动失败'), color: 'error' })
  }
}

async function loadRegistrations() {
  loading.value = true
  try {
    const res = await $fetch<ListResponse>(`/api/admin/activities/${activityId}/registrations`, {
      credentials: 'include',
      query: { page: page.value, pageSize }
    })
    rows.value = res.data
    total.value = res.pagination.total
    stats.value = res.stats
  } catch (err) {
    toast.add({ title: apiErrorMessage(err, '加载名单失败'), color: 'error' })
  } finally {
    loading.value = false
  }
}

watch(page, () => loadRegistrations())

const columns = [
  { accessorKey: 'userName', header: '昵称' },
  { accessorKey: 'userPhone', header: '手机号' },
  { accessorKey: 'status', header: '状态' },
  { accessorKey: 'checkInMethod', header: '签到方式' },
  { accessorKey: 'checkInAt', header: '签到时间' },
  { accessorKey: 'createdAt', header: '报名时间' },
  { id: 'actions', header: '操作' }
]

const STATUS_LABEL: Record<RegistrationRow['status'], string> = {
  registered: '已报名',
  cancelled: '已取消',
  checked_in: '已签到'
}

function statusColor(s: RegistrationRow['status']): string {
  if (s === 'checked_in') return 'success'
  if (s === 'cancelled') return 'neutral'
  return 'primary'
}

function checkInMethodLabel(m: RegistrationRow['checkInMethod']): string {
  if (m === 'manual') return '管理员补签'
  if (m === 'scan') return '扫码签到'
  return '—'
}

/** 点击补签：仅打开确认弹窗，不发起任何请求。 */
function askCheckIn(row: RegistrationRow) {
  checkInTarget.value = row
  checkInOpen.value = true
}

/** 确认补签后才调用后端；取消不会进入此函数。 */
async function confirmCheckIn() {
  const row = checkInTarget.value
  if (!row) return
  checkInUserId.value = row.userId
  try {
    await $fetch(`/api/admin/activities/${activityId}/manual-check-in`, {
      method: 'POST',
      credentials: 'include',
      body: { userId: row.userId }
    })
    toast.add({ title: `已为 ${row.userName} 补签`, color: 'success' })
    checkInOpen.value = false
    await loadRegistrations()
  } catch (err) {
    toast.add({ title: apiErrorMessage(err), color: 'error' })
  } finally {
    checkInUserId.value = null
  }
}

// ===== 编辑活动 =====
const CATEGORIES = ['爱心物资', '助学帮扶', '传统文化', '乡村振兴', '关爱群体']

const editOpen = ref(false)
const editSubmitting = ref(false)
const editFormRef = ref()

function emptyEditForm() {
  return {
    title: '',
    description: '',
    coverUrl: '',
    categories: [] as string[],
    locName: '',
    locAddress: '',
    locLatitude: '',
    locLongitude: '',
    startTime: '',
    endTime: '',
    registerDeadline: '',
    capacity: '',
    points: ''
  }
}
const editForm = reactive(emptyEditForm())

function isoToLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function openEdit() {
  if (!activity.value) return
  const a = activity.value
  Object.assign(editForm, {
    ...emptyEditForm(),
    title: a.title,
    description: a.description ?? '',
    coverUrl: a.coverUrl ?? '',
    categories: [...(a.categories ?? [])],
    locName: a.location?.name ?? '',
    locAddress: a.location?.address ?? '',
    locLatitude: a.location?.latitude != null ? String(a.location.latitude) : '',
    locLongitude: a.location?.longitude != null ? String(a.location.longitude) : '',
    startTime: isoToLocalInput(a.startTime),
    endTime: isoToLocalInput(a.endTime),
    registerDeadline: isoToLocalInput(a.registerDeadline),
    capacity: a.capacity != null ? String(a.capacity) : '',
    points: String(a.points ?? 0)
  })
  editOpen.value = true
  nextTick(() => editFormRef.value?.clear?.())
}

/**
 * UForm 校验失败时的统一处理：
 *  1. 弹全局 error toast（首条原因）
 *  2. 滚动定位到第一个出错字段
 */
function onEditError(payload: { errors: Array<{ name?: string, message?: string, id?: string }> }) {
  const errs = payload.errors ?? []
  const first = errs[0]
  if (!first) return
  toast.add({
    title: '请修正表单后再提交',
    description: first.message || '存在表单校验错误',
    color: 'error'
  })
  const targetId = first.id
  if (targetId) {
    nextTick(() => {
      const el = document.getElementById(targetId)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus?.()
    })
  }
}

function toggleCategory(c: string) {
  const i = editForm.categories.indexOf(c)
  if (i >= 0) editForm.categories.splice(i, 1)
  else editForm.categories.push(c)
}

function validateEdit(s: typeof editForm): FormError[] {
  const errors: FormError[] = []
  const title = s.title.trim()
  if (title.length < 2 || title.length > 50) errors.push({ name: 'title', message: '活动标题需 2~50 个字' })
  if (s.description.length > 2000) errors.push({ name: 'description', message: '活动详情不能超过 2000 字' })
  if (s.coverUrl.trim() && !/^https?:\/\/.+/.test(s.coverUrl.trim())) {
    errors.push({ name: 'coverUrl', message: '封面需为合法 http(s) 链接（留空表示无封面）' })
  }
  if (!s.categories.length) errors.push({ name: 'categories', message: '请至少选择一个活动分类' })

  const locName = s.locName.trim()
  const locAddress = s.locAddress.trim()
  if (!locName) errors.push({ name: 'locName', message: '地点名称必填' })
  else if (locName.length > 100) errors.push({ name: 'locName', message: '地点名称不超过 100 字' })
  if (!locAddress) errors.push({ name: 'locAddress', message: '详细地址必填' })
  else if (locAddress.length > 200) errors.push({ name: 'locAddress', message: '详细地址不超过 200 字' })

  const lat = s.locLatitude.trim()
  const lng = s.locLongitude.trim()
  if ((lat === '') !== (lng === '')) {
    errors.push({ name: 'locLatitude', message: '经纬度必须同时提供或同时留空' })
  }
  if (lat && (Number.isNaN(Number(lat)) || Number(lat) < -90 || Number(lat) > 90)) {
    errors.push({ name: 'locLatitude', message: '纬度范围 -90 ~ 90' })
  }
  if (lng && (Number.isNaN(Number(lng)) || Number(lng) < -180 || Number(lng) > 180)) {
    errors.push({ name: 'locLongitude', message: '经度范围 -180 ~ 180' })
  }

  if (!s.startTime || Number.isNaN(new Date(s.startTime).getTime())) {
    errors.push({ name: 'startTime', message: '请选择开始时间' })
  }
  if (!s.endTime || Number.isNaN(new Date(s.endTime).getTime())) {
    errors.push({ name: 'endTime', message: '请选择结束时间' })
  } else if (s.startTime && new Date(s.endTime) <= new Date(s.startTime)) {
    errors.push({ name: 'endTime', message: '结束时间必须晚于开始时间' })
  }
  if (s.registerDeadline) {
    if (Number.isNaN(new Date(s.registerDeadline).getTime())) {
      errors.push({ name: 'registerDeadline', message: '报名截止时间格式不正确' })
    } else if (s.startTime && new Date(s.registerDeadline) > new Date(s.startTime)) {
      errors.push({ name: 'registerDeadline', message: '报名截止时间不能晚于活动开始时间' })
    }
  }

  if (s.capacity.trim() !== '') {
    const cap = Number(s.capacity)
    if (!Number.isInteger(cap) || cap < 1 || cap > 99999) {
      errors.push({ name: 'capacity', message: '人数上限需为 1~99999 的整数（留空表示不限）' })
    } else if (activity.value && cap < activity.value.registeredCount) {
      errors.push({ name: 'capacity', message: `人数上限不能低于已报名人数（${activity.value.registeredCount}）` })
    }
  }
  const pts = Number(s.points)
  if (s.points.trim() === '' || !Number.isInteger(pts) || pts < 0 || pts > 9999) {
    errors.push({ name: 'points', message: '参与积分需为 0~9999 的整数' })
  }
  return errors
}

/** 组装更新请求体；报名截止与人数上限留空映射为 null（清空），坐标留空映射为 null。 */
function buildEditPayload() {
  const s = editForm
  const lat = s.locLatitude.trim()
  const lng = s.locLongitude.trim()
  return {
    title: s.title.trim(),
    description: s.description,
    coverUrl: s.coverUrl.trim() || null,
    categories: [...s.categories],
    location: {
      name: s.locName.trim(),
      address: s.locAddress.trim(),
      latitude: lat ? Number(lat) : null,
      longitude: lng ? Number(lng) : null
    },
    startTime: new Date(s.startTime).toISOString(),
    endTime: new Date(s.endTime).toISOString(),
    registerDeadline: s.registerDeadline ? new Date(s.registerDeadline).toISOString() : null,
    capacity: s.capacity.trim() === '' ? null : Number(s.capacity),
    points: Number(s.points)
  }
}

async function onEditSubmit(_e: FormSubmitEvent<typeof editForm>) {
  editSubmitting.value = true
  try {
    await $fetch(`/api/admin/activities/${activityId}`, {
      method: 'PUT',
      credentials: 'include',
      body: buildEditPayload()
    })
    toast.add({ title: '活动已更新', color: 'success' })
    editOpen.value = false
    await loadActivity()
  } catch (err) {
    toast.add({ title: apiErrorMessage(err), color: 'error' })
  } finally {
    editSubmitting.value = false
  }
}

// ===== 地图选点 =====
const mapPickerOpen = ref(false)

function openMapPicker() {
  mapPickerOpen.value = true
}

function onMapPicked(loc: { name: string, address: string, latitude: number, longitude: number }) {
  editForm.locName = loc.name
  editForm.locAddress = loc.address
  editForm.locLatitude = String(loc.latitude)
  editForm.locLongitude = String(loc.longitude)
}

/** 已有合法坐标时作为地图初始中心。 */
const mapInitial = computed(() => {
  const lat = Number(editForm.locLatitude)
  const lng = Number(editForm.locLongitude)
  return Number.isFinite(lat) && Number.isFinite(lng) && editForm.locLatitude.trim() !== ''
    ? { latitude: lat, longitude: lng }
    : null
})

onMounted(async () => {
  await loadActivity()
  await loadRegistrations()
})
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-3">
      <div>
        <NuxtLink
          to="/admin/activities"
          class="text-sm text-primary hover:underline"
        >
          ← 返回活动列表
        </NuxtLink>
        <h1 class="text-xl font-semibold mt-1">
          {{ activity?.title ?? '活动详情' }}
        </h1>
      </div>
      <UButton
        v-if="activity && activity.status !== 'cancelled'"
        icon="i-lucide-pencil"
        label="编辑活动"
        class="shrink-0"
        @click="openEdit"
      />
    </div>

    <UCard v-if="activity">
      <dl class="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-6 text-sm">
        <div>
          <dt class="text-muted">
            开始时间
          </dt>
          <dd>{{ formatDateTime(activity.startTime) }}</dd>
        </div>
        <div>
          <dt class="text-muted">
            结束时间
          </dt>
          <dd>{{ formatDateTime(activity.endTime) }}</dd>
        </div>
        <div>
          <dt class="text-muted">
            地点
          </dt>
          <dd>{{ activity.location.name }}（{{ activity.location.address }}）</dd>
        </div>
        <div>
          <dt class="text-muted">
            报名截止
          </dt>
          <dd>{{ formatDateTime(activity.registerDeadline) }}</dd>
        </div>
        <div>
          <dt class="text-muted">
            名额
          </dt>
          <dd>
            已报 {{ stats.registeredCount }} /
            {{ stats.capacity === null ? '不限' : `上限 ${stats.capacity}` }}，
            已签到 {{ stats.checkedInCount }}
          </dd>
        </div>
        <div>
          <dt class="text-muted">
            参与积分
          </dt>
          <dd>{{ activity.points }} 分</dd>
        </div>
        <div>
          <dt class="text-muted">
            状态
          </dt>
          <dd>{{ activity.status === 'cancelled' ? '已取消' : '进行中/未开始' }}</dd>
        </div>
      </dl>
      <p
        v-if="activity.description"
        class="text-sm mt-4 whitespace-pre-line text-muted"
      >
        {{ activity.description }}
      </p>
    </UCard>

    <UCard>
      <template #header>
        <h2 class="text-base font-medium">
          报名 / 签到名单（{{ total }}）
        </h2>
      </template>
      <UTable
        :data="rows"
        :columns="columns"
        :loading="loading"
        class="hidden md:block"
      >
        <template #userPhone-cell="{ row }">
          {{ row.original.userPhone || '—' }}
        </template>
        <template #status-cell="{ row }">
          <UBadge
            :color="(statusColor(row.original.status) as 'primary' | 'success' | 'neutral')"
            variant="subtle"
            size="sm"
          >
            {{ STATUS_LABEL[row.original.status] }}
          </UBadge>
        </template>
        <template #checkInMethod-cell="{ row }">
          <span v-if="row.original.checkInMethod === 'manual'">管理员补签</span>
          <span v-else-if="row.original.checkInMethod === 'scan'">扫码签到</span>
          <span
            v-else
            class="text-muted"
          >—</span>
        </template>
        <template #checkInAt-cell="{ row }">
          <span class="text-sm text-muted">{{ formatDateTime(row.original.checkInAt) }}</span>
        </template>
        <template #createdAt-cell="{ row }">
          <span class="text-sm text-muted">{{ formatDateTime(row.original.createdAt) }}</span>
        </template>
        <template #actions-cell="{ row }">
          <UButton
            v-if="row.original.status === 'registered'"
            color="primary"
            variant="ghost"
            size="xs"
            icon="i-lucide-check-check"
            label="补签"
            :loading="checkInUserId === row.original.userId"
            @click="askCheckIn(row.original)"
          />
          <span
            v-else
            class="text-muted text-xs"
          >—</span>
        </template>
        <template #empty>
          <div class="py-10 text-center text-sm text-muted">
            暂无报名记录
          </div>
        </template>
      </UTable>

      <!-- 移动端卡片列表 -->
      <div class="md:hidden">
        <div
          v-if="loading && !rows.length"
          class="py-10 text-center text-sm text-muted"
        >
          加载中…
        </div>
        <div
          v-else-if="!rows.length"
          class="py-10 text-center text-sm text-muted"
        >
          暂无报名记录
        </div>
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.id"
            class="py-4 space-y-1.5"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-medium truncate">
                  {{ row.userName }}
                </p>
                <p class="text-sm text-muted">
                  {{ row.userPhone || '未填写手机号' }}
                </p>
              </div>
              <UBadge
                :color="(statusColor(row.status) as 'primary' | 'success' | 'neutral')"
                variant="subtle"
                size="sm"
                class="shrink-0"
              >
                {{ STATUS_LABEL[row.status] }}
              </UBadge>
            </div>
            <p class="text-xs text-muted">
              报名 {{ formatDateTime(row.createdAt) }}
            </p>
            <p
              v-if="row.checkInAt"
              class="text-xs text-muted"
            >
              签到（{{ checkInMethodLabel(row.checkInMethod) }}）{{ formatDateTime(row.checkInAt) }}
            </p>
            <UButton
              v-if="row.status === 'registered'"
              color="primary"
              variant="soft"
              size="sm"
              icon="i-lucide-check-check"
              label="补签"
              :loading="checkInUserId === row.userId"
              class="w-full mt-1"
              @click="askCheckIn(row)"
            />
          </li>
        </ul>
      </div>

      <div
        v-if="total > pageSize"
        class="flex justify-center mt-4"
      >
        <UPagination
          v-model:page="page"
          :total="total"
          :items-per-page="pageSize"
        />
      </div>
    </UCard>

    <!-- 补签确认：确认后才发起请求，取消不发任何请求 -->
    <UModal
      v-model:open="checkInOpen"
      title="手动补签"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm">
            确认为
            <span class="font-medium">{{ checkInTarget?.userName || '该用户' }}</span>
            补签吗？补签后状态将标记为已签到，此操作不可撤销。
          </p>
          <div class="flex justify-end gap-2 w-full">
            <UButton
              color="neutral"
              variant="ghost"
              label="取消"
              :disabled="checkInUserId !== null"
              @click="checkInOpen = false"
            />
            <UButton
              color="primary"
              label="确认补签"
              :loading="checkInUserId !== null"
              @click="confirmCheckIn"
            />
          </div>
        </div>
      </template>
    </UModal>

    <!-- 编辑活动 -->
    <UModal
      v-model:open="editOpen"
      title="编辑活动"
      class="w-full max-w-2xl"
    >
      <template #body>
        <UForm
          ref="editFormRef"
          :state="editForm"
          :validate="validateEdit"
          class="space-y-4"
          @submit="onEditSubmit"
          @error="onEditError"
        >
          <UFormField
            label="活动标题"
            name="title"
            required
          >
            <UInput
              v-model="editForm.title"
              class="w-full"
              maxlength="50"
              placeholder="2~50 字"
            />
          </UFormField>

          <UFormField
            label="活动分类"
            name="categories"
            required
          >
            <div class="flex flex-wrap gap-2">
              <UButton
                v-for="c in CATEGORIES"
                :key="c"
                :color="editForm.categories.includes(c) ? 'primary' : 'neutral'"
                :variant="editForm.categories.includes(c) ? 'solid' : 'outline'"
                size="xs"
                :label="c"
                @click="toggleCategory(c)"
              />
            </div>
          </UFormField>

          <UFormField
            label="活动详情"
            name="description"
          >
            <UTextarea
              v-model="editForm.description"
              :rows="3"
              maxlength="2000"
              class="w-full"
              placeholder="介绍活动内容、注意事项等（不超过 2000 字）"
            />
          </UFormField>

          <UFormField
            label="封面图 URL"
            name="coverUrl"
          >
            <UInput
              v-model="editForm.coverUrl"
              class="w-full"
              placeholder="https://…（留空表示无封面）"
            />
          </UFormField>

          <div class="rounded-md border border-default p-3 space-y-3">
            <div class="flex items-center">
              <p class="text-sm font-medium">
                活动地点
              </p>
              <UButton
                label="地图选点"
                icon="i-lucide-map-pinned"
                size="xs"
                color="neutral"
                variant="outline"
                class="ml-auto"
                @click="openMapPicker"
              />
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <UFormField
                label="地点名称"
                name="locName"
                required
              >
                <UInput
                  v-model="editForm.locName"
                  class="w-full"
                  maxlength="100"
                />
              </UFormField>
              <UFormField
                label="详细地址"
                name="locAddress"
                required
              >
                <UInput
                  v-model="editForm.locAddress"
                  class="w-full"
                  maxlength="200"
                />
              </UFormField>
              <UFormField
                label="纬度"
                name="locLatitude"
              >
                <UInput
                  v-model="editForm.locLatitude"
                  type="number"
                  step="0.000001"
                  class="w-full"
                  placeholder="-90 ~ 90（可留空）"
                />
              </UFormField>
              <UFormField
                label="经度"
                name="locLongitude"
              >
                <UInput
                  v-model="editForm.locLongitude"
                  type="number"
                  step="0.000001"
                  class="w-full"
                  placeholder="-180 ~ 180（可留空）"
                />
              </UFormField>
            </div>
          </div>

          <div class="rounded-md border border-default p-3 space-y-3">
            <p class="text-sm font-medium">
              活动时间
            </p>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <UFormField
                label="开始时间"
                name="startTime"
                required
              >
                <UInput
                  v-model="editForm.startTime"
                  type="datetime-local"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="结束时间"
                name="endTime"
                required
              >
                <UInput
                  v-model="editForm.endTime"
                  type="datetime-local"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="报名截止"
                name="registerDeadline"
                hint="留空=开始前均可报"
              >
                <UInput
                  v-model="editForm.registerDeadline"
                  type="datetime-local"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <UFormField
              label="人数上限"
              name="capacity"
              hint="留空表示不限名额"
            >
              <UInput
                v-model="editForm.capacity"
                type="number"
                min="1"
                max="99999"
                class="w-full"
                placeholder="1~99999"
              />
            </UFormField>
            <UFormField
              label="参与积分"
              name="points"
              required
              hint="0 = 不计分"
            >
              <UInput
                v-model="editForm.points"
                type="number"
                min="0"
                max="9999"
                class="w-full"
                placeholder="0~9999"
              />
            </UFormField>
          </div>

          <div class="flex justify-end gap-2 pt-2 w-full">
            <UButton
              color="neutral"
              variant="ghost"
              label="取消"
              @click="editOpen = false"
            />
            <UButton
              type="submit"
              label="保存修改"
              :loading="editSubmitting"
            />
          </div>
        </UForm>
      </template>
    </UModal>

    <!-- 地图选点（key 来自 GET /api/settings 的 map.qqmap_key） -->
    <MapLocationPickerModal
      v-model:open="mapPickerOpen"
      :initial="mapInitial"
      @select="onMapPicked"
    />
  </div>
</template>
