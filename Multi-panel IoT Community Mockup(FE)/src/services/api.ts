/**
 * API Service - IoT Community Hub
 * Gọi backend Spring Boot (SRS Phụ lục B). Mặc định đi qua proxy của Vite: /api -> http://localhost:3000
 * (xem vite.config.ts). Đặt VITE_API_BASE_URL nếu muốn gọi thẳng một địa chỉ khác.
 */

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')

/* ────────────────────────────────────────────────────────────────────────
 * Kiểu dữ liệu dùng chung cho UI
 * ──────────────────────────────────────────────────────────────────────── */

export interface ChartSeriesPoint {
  time: string
  temperature: number | null
  light: number | null
  humidity: number | null
}

export interface User {
  user_id: number
  username: string
  full_name: string
  email: string
  student_code: string | null
  avatar_url: string | null
  role: 'admin' | 'user'
  status: string
  created_at: string | null
}

export interface Device {
  device_id: number
  device_code: string
  device_name: string
  current_state: 'ON' | 'OFF'
  brightness: number | null
  mode: 'MANUAL' | 'BLINK'
  blink_interval_ms: number | null
  location: string | null
  status: 'active' | 'inactive'
}

export type DeviceActionLabel = 'BẬT' | 'TẮT' | 'NHẤP NHÁY'
export type DeviceActionStatus = 'Thành công' | 'Thất bại' | 'Đang xử lý' | 'Chưa xác nhận'

export interface DeviceActionRecord {
  id: string // "#H05"
  action_id: number
  performed_at: string // ISO 8601
  display_time: string // "16/08 08:00:12"
  device_id: number
  device_code: string
  device_name: string
  action: DeviceActionLabel
  brightness: number | null
  status: DeviceActionStatus
  message: string | null
  performed_by: string
  source: string
}

// 'Wind' chỉ có ở mock frontend (services/mockWindApi.ts), backend không có loại này
export type SensorKind = 'Temperature' | 'Humidity' | 'Light' | 'Wind'

export interface IndividualSensorReading {
  id: string // "#003"
  data_id: number
  type: SensorKind
  value: number
  unit: string
  formattedValue: string
  status: 'normal' | 'warning'
  timestamp: string // "2026-10-13 17:11:49"
}

export interface PaginatedResult<T> {
  success: boolean
  total: number
  page: number
  limit: number
  totalPages: number
  data: T[]
}

export interface DashboardStats {
  devices_total: number
  devices_active: number
  devices_on: number
  device_online: boolean
  records_today: number
  warnings_today: number
  actions_today: number
  records_total: number
  uptime_percent: number
  last_data_at: string | null
  mqtt_connected: boolean
  simulator: boolean
}

export interface ControlResult {
  success: boolean
  action_id: number
  device_id: number
  device_code: string
  requested_state: 'ON' | 'OFF' | 'BLINK'
  brightness: number
  is_confirmed: boolean
  status: string
  current_state?: 'ON' | 'OFF'
  current_brightness?: number
  mode?: 'MANUAL' | 'BLINK'
  message?: string
}

/* ────────────────────────────────────────────────────────────────────────
 * Phiên đăng nhập (token JWT)
 * "Ghi nhớ đăng nhập" -> localStorage, ngược lại -> sessionStorage (mất khi đóng trình duyệt)
 * ──────────────────────────────────────────────────────────────────────── */

interface Session {
  token: string
  refresh_token?: string
  user: User
}

const SESSION_KEY = 'iot_hub_session'

function readStore(store: () => Storage): Session | null {
  try {
    const raw = store().getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

let session: Session | null = readStore(() => localStorage) ?? readStore(() => sessionStorage)
let sessionPersistent = readStore(() => localStorage) !== null

function saveSession(next: Session | null, persistent = sessionPersistent) {
  session = next
  sessionPersistent = persistent
  for (const store of [() => localStorage, () => sessionStorage]) {
    try {
      store().removeItem(SESSION_KEY)
    } catch {
      /* trình duyệt chặn storage: vẫn giữ phiên trong bộ nhớ */
    }
  }
  if (!next) return
  try {
    ;(persistent ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(next))
  } catch {
    /* bỏ qua */
  }
}

export function getStoredUser(): User | null {
  return session?.user ?? null
}

export function getToken(): string | null {
  return session?.token ?? null
}

let onUnauthorized: (() => void) | null = null
/** AppContext đăng ký hàm này để đưa người dùng về trang đăng nhập khi token hết hạn. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn
}

/* ────────────────────────────────────────────────────────────────────────
 * Gọi HTTP
 * ──────────────────────────────────────────────────────────────────────── */

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const OFFLINE_MESSAGE = 'Không kết nối được tới backend (http://localhost:3000). Kiểm tra backend đã chạy chưa.'

type Query = Record<string, string | number | boolean | null | undefined>

function withQuery(path: string, query?: Query) {
  if (!query) return path
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
  }
  const s = qs.toString()
  return s ? `${path}?${s}` : path
}

async function rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const token = getToken()
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
  try {
    return await fetch(API_BASE + path, { ...init, headers })
  } catch {
    throw new ApiError(0, OFFLINE_MESSAGE)
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  let message = ''
  try {
    const body = await res.json()
    message = body?.message ?? ''
  } catch {
    /* không phải JSON (vd. proxy Vite báo backend tắt) */
  }
  if (!message) {
    message = res.status >= 500 && res.status !== 503 ? OFFLINE_MESSAGE : `Lỗi ${res.status}`
  }
  return new ApiError(res.status, message)
}

let refreshing: Promise<boolean> | null = null

/** Token hết hạn nhưng có refresh_token (ghi nhớ đăng nhập) -> xin token mới một lần. */
function tryRefresh(): Promise<boolean> {
  const refreshToken = session?.refresh_token
  if (!refreshToken) return Promise.resolve(false)
  refreshing ??= (async () => {
    try {
      const res = await fetch(API_BASE + '/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      })
      if (!res.ok) return false
      const body = await res.json()
      saveSession({ token: body.token, refresh_token: body.refresh_token ?? refreshToken, user: body.user ?? session!.user })
      return true
    } catch {
      return false
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let res = await rawFetch(path, init)
  if (res.status === 401 && session) {
    if (await tryRefresh()) {
      res = await rawFetch(path, init)
    }
    if (res.status === 401) {
      saveSession(null)
      onUnauthorized?.()
    }
  }
  return res
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authedFetch(path, init)
  if (!res.ok) throw await errorFrom(res)
  return (await res.json()) as T
}

async function download(path: string, fallbackName: string) {
  const res = await authedFetch(path)
  if (!res.ok) throw await errorFrom(res)
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

interface RawPage<T> {
  success: boolean
  total: number
  page: number
  limit: number
  total_pages: number
  data: T[]
}

function toPage<R, T>(raw: RawPage<R>, map: (r: R) => T): PaginatedResult<T> {
  return {
    success: raw.success,
    total: raw.total,
    page: raw.page,
    limit: raw.limit,
    totalPages: raw.total_pages,
    data: raw.data.map(map),
  }
}

/* ────────────────────────────────────────────────────────────────────────
 * UC0 - Xác thực (B.2)
 * ──────────────────────────────────────────────────────────────────────── */

export async function login(identifier: string, password: string, rememberMe: boolean): Promise<User> {
  const res = await rawFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password, remember_me: rememberMe }),
  })
  if (!res.ok) throw await errorFrom(res)
  const body = await res.json()
  saveSession({ token: body.token, refresh_token: body.refresh_token, user: body.user }, rememberMe)
  return body.user as User
}

export async function logout() {
  const refreshToken = session?.refresh_token
  try {
    await rawFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({ refresh_token: refreshToken ?? null }) })
  } catch {
    /* backend tắt vẫn cho đăng xuất ở phía trình duyệt */
  }
  saveSession(null)
}

export async function fetchMe(): Promise<User> {
  const body = await request<{ user: User }>('/api/auth/me')
  if (session) saveSession({ ...session, user: body.user })
  return body.user
}

/* ────────────────────────────────────────────────────────────────────────
 * UC1/UC2 - Cảm biến (B.3)
 * ──────────────────────────────────────────────────────────────────────── */

/** N thời điểm gần nhất (mỗi điểm đủ 3 cảm biến) cho biểu đồ LIVE. */
export async function fetchLiveSeries(points = 16): Promise<ChartSeriesPoint[]> {
  const body = await request<{ series: ChartSeriesPoint[] }>(withQuery('/api/sensors/live', { points }))
  return body.series
}

/** B.3.2 - today: trung bình theo giờ; week/month: trung bình theo ngày. */
export async function fetchSensorHistory(
  range: 'today' | 'week' | 'month',
  type: 'all' | 'temperature' | 'light' | 'humidity' = 'all'
): Promise<{ series: ChartSeriesPoint[]; hasData: boolean }> {
  const body = await request<{ series: ChartSeriesPoint[]; has_data: boolean }>(
    withQuery('/api/sensors/history', { range, type })
  )
  return { series: body.series, hasData: body.has_data }
}

export type ReadingSort =
  | 'Newest First'
  | 'Oldest First'
  | 'Value High to Low'
  | 'Value Low to High'
  | 'No Asc'
  | 'No Desc'
  | 'Id Asc'
  | 'Id Desc'
  | 'Name Asc'
  | 'Name Desc'

export interface IndividualReadingQueryParams {
  page?: number
  limit?: number
  search?: string
  type?: 'All Types' | SensorKind | 'Time'
  sort?: ReadingSort
}

const READING_SORT_PARAM: Record<ReadingSort, string> = {
  'Newest First': 'newest',
  'Oldest First': 'oldest',
  'Value High to Low': 'value_desc',
  'Value Low to High': 'value_asc',
  'No Asc': 'id_asc',
  'No Desc': 'id_desc',
  'Id Asc': 'id_asc',
  'Id Desc': 'id_desc',
  'Name Asc': 'type_asc',
  'Name Desc': 'type_desc',
}

const SENSOR_KIND: Record<string, SensorKind> = {
  temperature: 'Temperature',
  humidity: 'Humidity',
  light: 'Light',
}

function readingQuery(p: IndividualReadingQueryParams): Query {
  const type = p.type ?? 'All Types'
  return {
    search: p.search?.trim(),
    // "Thời gian": tìm theo chuỗi thời gian trên cả 3 loại; còn lại backend tự nhận diện (#ID / giá trị / thời gian)
    search_by: type === 'Time' ? 'time' : 'auto',
    type: type === 'All Types' || type === 'Time' ? 'all' : type.toLowerCase(),
    sort: READING_SORT_PARAM[p.sort ?? 'Newest First'],
  }
}

interface RawReading {
  id: string
  data_id: number
  sensor_type: string
  value: number
  unit: string
  formatted_value: string
  status: 'normal' | 'warning'
  timestamp: string
}

export async function fetchSensorReadings(
  params: IndividualReadingQueryParams = {}
): Promise<PaginatedResult<IndividualSensorReading>> {
  const raw = await request<RawPage<RawReading>>(
    withQuery('/api/sensors/readings', { ...readingQuery(params), page: params.page ?? 1, limit: params.limit ?? 10 })
  )
  return toPage(raw, (r) => ({
    id: r.id,
    data_id: r.data_id,
    type: SENSOR_KIND[r.sensor_type] ?? 'Temperature',
    value: r.value,
    unit: r.unit,
    formattedValue: r.formatted_value,
    status: r.status,
    timestamp: r.timestamp,
  }))
}

/** Xuất CSV toàn bộ bản ghi khớp bộ lọc (không chỉ trang đang xem). */
export function exportSensorReadingsCsv(params: IndividualReadingQueryParams = {}) {
  return download(withQuery('/api/sensors/readings/export', readingQuery(params)), 'sensor_readings.csv')
}

/* ────────────────────────────────────────────────────────────────────────
 * UC3/UC5 - Thiết bị (B.4)
 * ──────────────────────────────────────────────────────────────────────── */

export async function fetchDevices(): Promise<Device[]> {
  const body = await request<{ data: Device[] }>('/api/devices')
  return body.data
}

/** B.4.2 - chờ thiết bị xác nhận tối đa 5 giây; quá hạn backend trả 408 (ném ApiError). */
export async function controlDevice(deviceId: number, action: 'ON' | 'OFF', brightness?: number): Promise<ControlResult> {
  return request<ControlResult>(`/api/devices/${deviceId}/control`, {
    method: 'PUT',
    body: JSON.stringify(brightness === undefined ? { action } : { action, brightness }),
  })
}

export interface DeviceActionsQueryParams {
  page?: number
  limit?: number
  search?: string
  device_name?: string
  action?: string
  status?: string
  sort?: 'Newest First' | 'Oldest First'
}

const ACTION_PARAM: Record<string, string> = { 'BẬT': 'ON', 'TẮT': 'OFF', 'NHẤP NHÁY': 'BLINK' }
const STATUS_PARAM: Record<string, string> = {
  'Thành công': 'success',
  'Thất bại': 'failed',
  'Đang xử lý': 'pending',
  'Chưa xác nhận': 'unconfirmed',
}

function actionQuery(p: DeviceActionsQueryParams): Query {
  return {
    search: p.search?.trim(),
    device: p.device_name && p.device_name !== 'all' ? p.device_name : undefined,
    action: p.action ? ACTION_PARAM[p.action] : undefined,
    status: p.status ? STATUS_PARAM[p.status] : undefined,
    sort: p.sort === 'Oldest First' ? 'oldest' : 'newest',
  }
}

interface RawAction {
  id: string
  action_id: number
  performed_at: string
  display_time: string
  device_id: number
  device_code: string
  device_name: string
  action_label: DeviceActionLabel
  brightness: number | null
  status_label: DeviceActionStatus
  message: string | null
  performed_by: string
  source_label: string
}

export async function fetchDeviceActions(params: DeviceActionsQueryParams): Promise<PaginatedResult<DeviceActionRecord>> {
  const raw = await request<RawPage<RawAction>>(
    withQuery('/api/devices/actions', { ...actionQuery(params), page: params.page ?? 1, limit: params.limit ?? 25 })
  )
  return toPage(raw, (r) => ({
    id: r.id,
    action_id: r.action_id,
    performed_at: r.performed_at,
    display_time: r.display_time,
    device_id: r.device_id,
    device_code: r.device_code,
    device_name: r.device_name,
    action: r.action_label,
    brightness: r.brightness,
    status: r.status_label,
    message: r.message,
    performed_by: r.performed_by,
    source: r.source_label,
  }))
}

export function exportDeviceActionsCsv(params: DeviceActionsQueryParams) {
  return download(withQuery('/api/devices/actions/export', actionQuery(params)), 'lich_su_hoat_dong.csv')
}

/* ────────────────────────────────────────────────────────────────────────
 * Thống kê cho trang Thông tin cá nhân
 * ──────────────────────────────────────────────────────────────────────── */

export async function fetchDashboardStats(): Promise<DashboardStats> {
  const body = await request<{ data: DashboardStats }>('/api/dashboard/stats')
  return body.data
}

/* ────────────────────────────────────────────────────────────────────────
 * Realtime - Server-Sent Events GET /api/stream
 * ──────────────────────────────────────────────────────────────────────── */

export interface SensorDataEvent {
  recorded_at: string
  point: ChartSeriesPoint
}

export interface StreamHandlers {
  onSensorData?: (e: SensorDataEvent) => void
  onDeviceState?: (d: Device) => void
  onDeviceAction?: () => void
  onMqttStatus?: (s: { connected: boolean }) => void
  onConnectionChange?: (connected: boolean) => void
}

/** Mở kênh SSE, tự kết nối lại sau 5 giây nếu bị ngắt. Trả về hàm đóng kênh. */
export function openStream(handlers: StreamHandlers): () => void {
  let es: EventSource | null = null
  let retry: ReturnType<typeof setTimeout> | null = null
  let closed = false

  const parse = <T,>(fn?: (data: T) => void) => (e: MessageEvent) => {
    if (!fn) return
    try {
      fn(JSON.parse(e.data) as T)
    } catch {
      /* bỏ qua bản tin lỗi */
    }
  }

  const connect = () => {
    const token = getToken()
    if (closed || !token) return
    es = new EventSource(`${API_BASE}/api/stream?token=${encodeURIComponent(token)}`)
    es.addEventListener('connected', () => handlers.onConnectionChange?.(true))
    es.addEventListener('sensor_data', parse(handlers.onSensorData))
    es.addEventListener('device_state', parse(handlers.onDeviceState))
    es.addEventListener('device_action', () => handlers.onDeviceAction?.())
    es.addEventListener('mqtt_status', parse(handlers.onMqttStatus))
    es.onerror = () => {
      handlers.onConnectionChange?.(false)
      // EventSource tự thử lại khi mất mạng; nếu đã đóng hẳn (vd. 401) thì mở lại sau 5 giây
      if (es?.readyState === EventSource.CLOSED && !closed) {
        es.close()
        retry = setTimeout(connect, 5000)
      }
    }
  }

  connect()
  return () => {
    closed = true
    if (retry) clearTimeout(retry)
    es?.close()
  }
}
