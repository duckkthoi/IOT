/**
 * Mock API cho cảm biến gió WIND-01 (chưa có phần cứng).
 * Giả lập một backend: sinh tốc độ gió (m/s) theo kiểu "random walk" mỗi 2 giây,
 * giữ bộ đệm các điểm gần nhất, trả về qua hàm async giống API thật.
 */

export interface WindPoint {
  time: string // HH:mm:ss, cùng định dạng trục X với các cảm biến khác
  wind: number // m/s
}

export const WIND_SENSOR = {
  sensor_code: 'WIND-01',
  sensor_name: 'Cảm biến tốc độ gió (mock)',
  unit: 'm/s',
  min: 0,
  max: 20,
}

const INTERVAL_MS = 2000
const BUFFER_SIZE = 500

const buffer: WindPoint[] = []
let current = 3 + Math.random() * 3
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<(p: WindPoint) => void>()

const clock = (d: Date) => d.toLocaleTimeString('vi-VN', { hour12: false })

function nextValue() {
  // Dao động nhỏ quanh giá trị trước, thỉnh thoảng có cơn gió giật
  const gust = Math.random() < 0.08 ? Math.random() * 4 : 0
  current += (Math.random() - 0.5) * 1.2 + gust - (current - 4) * 0.05
  current = Math.min(WIND_SENSOR.max, Math.max(WIND_SENSOR.min, current))
  return Math.round(current * 10) / 10
}

function push(at: Date) {
  const p = { time: clock(at), wind: nextValue() }
  buffer.push(p)
  if (buffer.length > BUFFER_SIZE) buffer.shift()
  return p
}

function ensureRunning() {
  if (timer) return
  // Sinh sẵn lịch sử ngắn để biểu đồ có dữ liệu ngay khi mở trang
  const now = Date.now()
  for (let i = 15; i >= 1; i--) push(new Date(now - i * INTERVAL_MS))
  timer = setInterval(() => {
    const p = push(new Date())
    listeners.forEach((l) => l(p))
  }, INTERVAL_MS)
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** GET /mock/sensors/wind/live?points=N */
export async function fetchWindLive(points = 16): Promise<WindPoint[]> {
  ensureRunning()
  await delay(120) // giả lập độ trễ mạng
  return buffer.slice(-points)
}

/** Kênh realtime giống SSE: gọi callback mỗi khi có điểm mới. Trả về hàm hủy đăng ký. */
export function subscribeWind(cb: (p: WindPoint) => void): () => void {
  ensureRunning()
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
