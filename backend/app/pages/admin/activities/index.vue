<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui'

interface ActivityRow {
  id: string
  title: string
  location: { name: string, address: string, latitude: number | null, longitude: number | null }
  startTime: string
  endTime: string
  status: 'published' | 'cancelled'
  state: 'upcoming' | 'ongoing' | 'ended' | 'cancelled'
  capacity: number | null
  registeredCount: number
  checkedInCount: number
  remaining: number | null
}
interface ListResponse {
  code: 'OK'
  data: ActivityRow[]
  pagination: { page: number, pageSize: number, total: number, totalPages: number }
}

const toast = useToast()
const route = useRoute()
const router = useRouter()

const rows = ref<ActivityRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = 10
const loading = ref(false)
const searchInput = ref('')
const keyword = ref('')
const state = ref<'active' | 'past' | 'cancelled'>('active')

const stateItems = [
  { label: '未开始/进行中', value: 'active' },
  { label: '已结束', value: 'past' },
  { label: '已取消', value: 'cancelled' }
]

async function load() {
  loading.value = true
  try {
    const res = await $fetch<ListResponse>('/api/admin/activities', {
      credentials: 'include',
      query: {
        page: page.value,
        pageSize,
        state: state.value,
        ...(keyword.value ? { keyword: keyword.value } : {})
      }
    })
    rows.value = res.data
    total.value = res.pagination.total
  } catch (err) {
    toast.add({ title: apiErrorMessage(err, '加载活动列表失败'), color: 'error' })
  } finally {
    loading.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (val) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    keyword.value = val.trim()
    page.value = 1
    load()
  }, 300)
})
watch([page, state], () => load())

const columns = [
  { accessorKey: 'title', header: '活动' },
  { accessorKey: 'startTime', header: '开始时间' },
  { accessorKey: 'location', header: '地点' },
  { accessorKey: 'state', header: '状态' },
  { accessorKey: 'registeredCount', header: '报名/上限' },
  { accessorKey: 'checkedInCount', header: '已签到' },
  { id: 'actions', header: '操作' }
]

const STATE_LABEL: Record<ActivityRow['state'], string> = {
  upcoming: '未开始',
  ongoing: '进行中',
  ended: '已结束',
  cancelled: '已取消'
}

function stateColor(s: ActivityRow['state']): string {
  if (s === 'ongoing') return 'success'
  if (s === 'cancelled' || s === 'ended') return 'neutral'
  return 'primary'
}

function capacityText(row: ActivityRow): string {
  return row.capacity === null ? `${row.registeredCount} / 不限` : `${row.registeredCount} / ${row.capacity}`
}

function openDetail(id: string) {
  router.push(`/admin/activities/${id}`)
}

// 取消确认
const cancelOpen = ref(false)
const cancelTarget = ref<ActivityRow | null>(null)
const cancelSubmitting = ref(false)

function askCancel(row: ActivityRow) {
  cancelTarget.value = row
  cancelOpen.value = true
}

async function onCancel() {
  if (!cancelTarget.value) return
  cancelSubmitting.value = true
  try {
    await $fetch(`/api/admin/activities/${cancelTarget.value.id}/cancel`, {
      method: 'POST',
      credentials: 'include'
    })
    toast.add({ title: '活动已取消', color: 'success' })
    cancelOpen.value = false
    await load()
  } catch (err) {
    toast.add({ title: apiErrorMessage(err), color: 'error' })
  } finally {
    cancelSubmitting.value = false
  }
}

// ===== 新建活动 =====
const CATEGORIES = ['爱心物资', '助学帮扶', '传统文化', '乡村振兴', '关爱群体']

const createOpen = ref(false)
const createSubmitting = ref(false)
const createFormRef = ref()

function emptyCreateForm() {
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
    points: '0'
  }
}
const createForm = reactive(emptyCreateForm())

/** 下一个整点的本地 datetime-local 值；结束时间默认 +2 小时。 */
function nextRoundHourInput(): string {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return toLocalInput(d)
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function openCreate() {
  Object.assign(createForm, emptyCreateForm())
  createForm.startTime = nextRoundHourInput()
  const end = new Date(createForm.startTime)
  end.setHours(end.getHours() + 2)
  createForm.endTime = toLocalInput(end)
  createOpen.value = true
  // 每次打开清空残留的字段错误提示
  nextTick(() => createFormRef.value?.clear?.())
}

/**
 * UForm 校验失败时的统一处理：
 *  1. 弹全局 error toast（首条原因 + 总错误数）
 *  2. 滚动定位到第一个出错字段
 */
function onCreateError(payload: { errors: Array<{ name?: string, message?: string, id?: string }> }) {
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
  const i = createForm.categories.indexOf(c)
  if (i >= 0) createForm.categories.splice(i, 1)
  else createForm.categories.push(c)
}

function validateCreate(s: typeof createForm): FormError[] {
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
    }
  }
  const pts = Number(s.points)
  if (s.points.trim() === '' || !Number.isInteger(pts) || pts < 0 || pts > 9999) {
    errors.push({ name: 'points', message: '参与积分需为 0~9999 的整数' })
  }
  return errors
}

/** 组装创建请求体；报名截止/人数上限留空映射为 null，坐标留空映射为 null。 */
function buildCreatePayload() {
  const s = createForm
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

async function onCreateSubmit(_e: FormSubmitEvent<typeof createForm>) {
  createSubmitting.value = true
  try {
    await $fetch('/api/admin/activities', {
      method: 'POST',
      credentials: 'include',
      body: buildCreatePayload()
    })
    toast.add({ title: '活动发布成功', color: 'success' })
    createOpen.value = false
    page.value = 1
    await load()
  } catch (err) {
    toast.add({ title: apiErrorMessage(err), color: 'error' })
  } finally {
    createSubmitting.value = false
  }
}

// ===== 地图选点 =====
const mapPickerOpen = ref(false)

function openMapPicker() {
  mapPickerOpen.value = true
}

function onMapPicked(loc: { name: string, address: string, latitude: number, longitude: number }) {
  createForm.locName = loc.name
  createForm.locAddress = loc.address
  createForm.locLatitude = String(loc.latitude)
  createForm.locLongitude = String(loc.longitude)
}

/** 已有合法坐标时作为地图初始中心。 */
const mapInitial = computed(() => {
  const lat = Number(createForm.locLatitude)
  const lng = Number(createForm.locLongitude)
  return Number.isFinite(lat) && Number.isFinite(lng) && createForm.locLatitude.trim() !== ''
    ? { latitude: lat, longitude: lng }
    : null
})

onMounted(() => {
  if (route.query.state === 'cancelled') state.value = 'cancelled'
  load()
})
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold">
          活动管理
        </h1>
        <p class="text-sm text-muted mt-1">
          共 {{ total }} 个活动
        </p>
      </div>
      <UButton
        label="新建活动"
        icon="i-lucide-plus"
        class="shrink-0"
        @click="openCreate"
      />
    </div>

    <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <USelect
        v-model="state"
        :items="stateItems"
        class="w-full sm:w-40"
      />
      <UInput
        v-model="searchInput"
        placeholder="搜索标题 / 地点"
        icon="i-lucide-search"
        class="w-full sm:w-64"
        clearable
      />
    </div>

    <UCard>
      <UTable
        :data="rows"
        :columns="columns"
        :loading="loading"
        class="hidden md:block"
      >
        <template #startTime-cell="{ row }">
          <span class="text-sm text-muted">{{ formatDateTime(row.original.startTime) }}</span>
        </template>

        <template #location-cell="{ row }">
          <span class="text-sm">{{ row.original.location.name }}</span>
        </template>

        <template #registeredCount-cell="{ row }">
          <span class="text-sm">{{ capacityText(row.original) }}</span>
        </template>

        <template #state-cell="{ row }">
          <UBadge
            :color="(stateColor(row.original.state) as 'primary' | 'success' | 'neutral')"
            variant="subtle"
            size="sm"
          >
            {{ STATE_LABEL[row.original.state] }}
          </UBadge>
        </template>

        <template #actions-cell="{ row }">
          <div class="flex items-center justify-end gap-1">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-eye"
              label="查看/名单"
              @click="openDetail(row.original.id)"
            />
            <UButton
              v-if="row.original.status === 'published'"
              color="error"
              variant="ghost"
              size="xs"
              icon="i-lucide-ban"
              label="取消活动"
              @click="askCancel(row.original)"
            />
          </div>
        </template>

        <template #empty>
          <div class="py-10 text-center text-sm text-muted">
            暂无活动数据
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
          暂无活动数据
        </div>
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.id"
            class="py-4 space-y-2"
          >
            <div class="flex items-start justify-between gap-3">
              <p class="font-medium min-w-0">
                {{ row.title }}
              </p>
              <UBadge
                :color="(stateColor(row.state) as 'primary' | 'success' | 'neutral')"
                variant="subtle"
                size="sm"
                class="shrink-0"
              >
                {{ STATE_LABEL[row.state] }}
              </UBadge>
            </div>
            <p class="text-sm text-muted flex items-center gap-1.5">
              <UIcon
                name="i-lucide-clock"
                class="size-3.5 shrink-0"
              />
              {{ formatDateTime(row.startTime) }}
            </p>
            <p class="text-sm text-muted flex items-center gap-1.5">
              <UIcon
                name="i-lucide-map-pin"
                class="size-3.5 shrink-0"
              />
              {{ row.location.name }}
            </p>
            <p class="text-sm text-muted">
              报名 {{ capacityText(row) }} · 已签到 {{ row.checkedInCount }}
            </p>
            <div class="flex gap-2 pt-1">
              <UButton
                color="primary"
                variant="soft"
                size="sm"
                icon="i-lucide-eye"
                label="查看 / 名单"
                class="flex-1"
                @click="openDetail(row.id)"
              />
              <UButton
                v-if="row.status === 'published'"
                color="error"
                variant="soft"
                size="sm"
                icon="i-lucide-ban"
                label="取消活动"
                @click="askCancel(row)"
              />
            </div>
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

    <UModal
      v-model:open="cancelOpen"
      title="取消活动"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm">
            确定取消活动
            <span class="font-medium">{{ cancelTarget?.title }}</span>
            吗？取消后活动不能再报名或签到，此操作不可恢复。
          </p>
          <div class="flex justify-end gap-2 w-full">
            <UButton
              color="neutral"
              variant="ghost"
              label="再想想"
              @click="cancelOpen = false"
            />
            <UButton
              color="error"
              label="确认取消"
              :loading="cancelSubmitting"
              @click="onCancel"
            />
          </div>
        </div>
      </template>
    </UModal>

    <!-- 新建活动 -->
    <UModal
      v-model:open="createOpen"
      title="新建活动"
      class="w-full max-w-2xl"
    >
      <template #body>
        <UForm
          ref="createFormRef"
          :state="createForm"
          :validate="validateCreate"
          class="space-y-4"
          @submit="onCreateSubmit"
          @error="onCreateError"
        >
          <UFormField
            label="活动标题"
            name="title"
            required
          >
            <UInput
              v-model="createForm.title"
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
                :color="createForm.categories.includes(c) ? 'primary' : 'neutral'"
                :variant="createForm.categories.includes(c) ? 'solid' : 'outline'"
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
              v-model="createForm.description"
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
              v-model="createForm.coverUrl"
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
                  v-model="createForm.locName"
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
                  v-model="createForm.locAddress"
                  class="w-full"
                  maxlength="200"
                />
              </UFormField>
              <UFormField
                label="纬度"
                name="locLatitude"
              >
                <UInput
                  v-model="createForm.locLatitude"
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
                  v-model="createForm.locLongitude"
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
                  v-model="createForm.startTime"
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
                  v-model="createForm.endTime"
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
                  v-model="createForm.registerDeadline"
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
                v-model="createForm.capacity"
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
                v-model="createForm.points"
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
              @click="createOpen = false"
            />
            <UButton
              type="submit"
              label="发布活动"
              :loading="createSubmitting"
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
