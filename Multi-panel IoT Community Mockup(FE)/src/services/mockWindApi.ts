/**
 * Mock API cho cảm biến gió WIND-01 (chưa có phần cứng).
 * Giả lập một backend: sinh tốc độ gió (m/s) theo kiểu "random walk" mỗi 2 giây,
 * giữ bộ đệm các điểm gần nhất, trả về qua hàm async giống API thật.
 * Dữ liệu chỉ nằm trong bộ nhớ trình duyệt: tải lại trang là sinh lại từ đầu.
 */
import type { IndividualSensorReading, PaginatedResult, ReadingSort } from './api'

export interface WindPoint {
  time: string // HH:mm:ss, cùng định dạng trục X với các cảm biến khác
  wind: number // m/s
}

/** Một lần đo trong bộ đệm (giống một dòng sensor_data). */
interface WindRecord {
  id: number
  at: Date
  wind: number
}

export const WIND_SENSOR = {
  sensor_code: 'WIND-01',
  sensor_name: 'Cảm biến tốc độ gió (mock)',
  unit: 'm/s',
  min: 0,
  max: 20,
  // Ngưỡng cảnh báo mock: gió trên 15 m/s coi là bất thường
  max_threshold: 15,
}

const INTERVAL_MS = 2000
const BUFFER_SIZE = 5000
// Sinh sẵn 30 phút lịch sử (900 điểm) để bảng tra cứu có dữ liệu ngay
const SEED_POINTS = 900

const buffer: WindRecord[] = []
let nextId = 1
let current = 3 + Math.random() * 3
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<(p: WindPoint) => void>()

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
const stamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock(d)}`

const toPoint = (r: WindRecord): WindPoint => ({ time: clock(r.at), wind: r.wind })

function nextValue() {
  // Dao động nhỏ quanh giá trị trước, thỉnh thoảng có cơn gió giật
  const gust = Math.random() < 0.08 ? Math.random() * 4 : 0
  current += (Math.random() - 0.5) * 1.2 + gust - (current - 4) * 0.05
  current = Math.min(WIND_SENSOR.max, Math.max(WIND_SENSOR.min, current))
  return Math.round(current * 10) / 10
}

function push(at: Date) {
  const r: WindRecord = { id: nextId++, at, wind: nextValue() }
  buffer.push(r)
  if (buffer.length > BUFFER_SIZE) buffer.shift()
  return r
}

function ensureRunning() {
  if (timer) return
  const now = Date.now()
  for (let i = SEED_POINTS; i >= 1; i--) push(new Date(now - i * INTERVAL_MS))
  timer = setInterval(() => {
    const p = toPoint(push(new Date()))
    listeners.forEach((l) => l(p))
  }, INTERVAL_MS)
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** GET /mock/sensors/wind/live?points=N */
export async function fetchWindLive(points = 16): Promise<WindPoint[]> {
  ensureRunning()
  await delay(120) // giả lập độ trễ mạng
  return buffer.slice(-points).map(toPoint)
}

/** Kênh realtime giống SSE: gọi callback mỗi khi có điểm mới. Trả về hàm hủy đăng ký. */
export function subscribeWind(cb: (p: WindPoint) => void): () => void {
  ensureRunning()
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/* ── Tra cứu lịch sử (trang Dữ liệu cảm biến, loại "Tốc độ gió") ── */

export interface WindReadingQuery {
  page?: number
  limit?: number
  search?: string
  sort?: ReadingSort
}

function toReading(r: WindRecord): IndividualSensorReading {
  return {
    id: `#W${r.id}`,
    data_id: r.id,
    type: 'Wind',
    value: r.wind,
    unit: WIND_SENSOR.unit,
    formattedValue: `${r.wind.toFixed(1)} ${WIND_SENSOR.unit}`,
    status: r.wind > WIND_SENSOR.max_threshold ? 'warning' : 'normal',
    timestamp: stamp(r.at),
  }
}

/**
 * Lọc giống search_by=auto của backend:
 * "#12" / "#W12" / "W12" -> theo mã; số -> theo giá trị (số nguyên khớp phần nguyên,
 * số thập phân khớp chính xác); còn lại -> theo chuỗi thời gian "yyyy-MM-dd HH:mm:ss".
 */
function matches(r: WindRecord, search: string): boolean {
  const idMatch = /^#?w?(\d+)$/i.exec(search)
  if (search.startsWith('#') || /^w\d+$/i.test(search)) {
    return idMatch !== null && r.id === Number(idMatch[1])
  }
  if (/^\d+(\.\d+)?$/.test(search)) {
    const n = Number(search)
    return search.includes('.') ? Math.abs(r.wind - n) < 1e-9 : Math.trunc(r.wind) === n
  }
  return stamp(r.at).includes(search)
}

function sorted(rows: WindRecord[], sort: ReadingSort): WindRecord[] {
  const byId = (a: WindRecord, b: WindRecord) => a.id - b.id
  const copy = [...rows]
  switch (sort) {
    case 'Oldest First':
    case 'No Asc':
    case 'Id Asc':
    case 'Name Asc':
      return copy.sort(byId)
    case 'Value High to Low':
      return copy.sort((a, b) => b.wind - a.wind || b.id - a.id)
    case 'Value Low to High':
      return copy.sort((a, b) => a.wind - b.wind || a.id - b.id)
    default: // Newest First, No/Id/Name Desc
      return copy.sort((a, b) => b.id - a.id)
  }
}

function query(search = '', sort: ReadingSort = 'Newest First') {
  ensureRunning()
  const s = search.trim()
  return sorted(s ? buffer.filter((r) => matches(r, s)) : buffer, sort)
}

/** GET /mock/sensors/wind/readings?page&limit&search&sort, cùng dạng với /api/sensors/readings */
export async function fetchWindReadings(params: WindReadingQuery = {}): Promise<PaginatedResult<IndividualSensorReading>> {
  const rows = query(params.search, params.sort)
  await delay(120)
  const limit = Math.min(500, Math.max(1, params.limit ?? 10))
  const page = Math.max(1, params.page ?? 1)
  const start = (page - 1) * limit
  return {
    success: true,
    total: rows.length,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(rows.length / limit)),
    data: rows.slice(start, start + limit).map(toReading),
  }
}

/** Xuất CSV toàn bộ bản ghi gió khớp bộ lọc (tạo file ngay trên trình duyệt). */
export async function exportWindReadingsCsv(params: Omit<WindReadingQuery, 'page' | 'limit'> = {}) {
  const rows = query(params.search, params.sort).map(toReading)
  const header = ['Mã bản ghi', 'Mã cảm biến', 'Loại cảm biến', 'Giá trị', 'Đơn vị', 'Trạng thái', 'Thời gian']
  const lines = rows.map((r) =>
    [r.id, WIND_SENSOR.sensor_code, 'wind', r.value, r.unit, r.status === 'warning' ? 'Cảnh báo' : 'Bình thường', r.timestamp].join(',')
  )
  const csv = '﻿' + [header.join(','), ...lines].join('\r\n')
  const now = new Date()
  const fileStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `wind_readings_${fileStamp}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
