import { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react'
import {
  ApiError,
  ChartSeriesPoint,
  Device,
  User,
  controlDevice,
  fetchDashboardStats,
  fetchDevices,
  fetchLiveSeries,
  fetchMe,
  getStoredUser,
  login as apiLogin,
  logout as apiLogout,
  openStream,
  setUnauthorizedHandler,
} from '../services/api'
import { WindPoint, fetchWindLive, subscribeWind } from '../services/mockWindApi'

export type RangeOption = 'today' | 'week' | 'month'
export type SensorTypeOption = 'all' | 'temperature' | 'light' | 'humidity'

const LIVE_POINTS = 16
// Firmware gửi mỗi 2 giây (16 điểm ≈ 32 giây gần nhất); quá 30 giây không có dữ liệu coi như mất tín hiệu (giống backend)
const OFFLINE_AFTER_MS = 30_000

export interface Notice {
  type: 'error' | 'success'
  text: string
}

interface AppContextType {
  theme: 'light' | 'dark'
  toggleTheme: () => void

  // Phiên đăng nhập
  user: User | null
  loginUser: (identifier: string, password: string, rememberMe: boolean) => Promise<void>
  logoutUser: () => Promise<void>

  // LED từ backend; pendingDevices = đang chờ thiết bị xác nhận lệnh
  devices: Device[]
  pendingDevices: Record<number, boolean>
  toggleLed: (deviceId: number) => void

  // Thông báo nổi (lỗi điều khiển, mất kết nối...)
  notice: Notice | null
  dismissNotice: () => void

  // Bộ lọc Dashboard
  range: RangeOption
  setRange: (r: RangeOption) => void
  sensorType: SensorTypeOption
  setSensorType: (t: SensorTypeOption) => void

  // Luồng dữ liệu thời gian thực; điểm cuối là giá trị hiện tại
  isLive: boolean
  setIsLive: (v: boolean | ((prev: boolean) => boolean)) => void
  liveSeries: ChartSeriesPoint[]
  // Cảm biến gió WIND-01 lấy từ mock API (services/mockWindApi.ts)
  windSeries: WindPoint[]

  // Trạng thái kết nối: trình duyệt <-> backend (SSE), backend <-> broker, thiết bị còn gửi dữ liệu
  streamConnected: boolean
  mqttConnected: boolean | null
  deviceOnline: boolean

  // Tăng mỗi khi có lệnh mới / đổi trạng thái xác nhận -> trang Lịch sử tải lại
  actionsVersion: number

  // Bộ lọc trang Lịch sử (giữ lại khi chuyển trang)
  historySearch: string
  setHistorySearch: (s: string) => void
  historyDevFilter: string
  setHistoryDevFilter: (d: string) => void
  historyActFilter: string
  setHistoryActFilter: (a: string) => void
  historyLimit: number
  setHistoryLimit: (l: number) => void
  historyPage: number
  setHistoryPage: (p: number) => void
}

const AppContext = createContext<AppContextType | null>(null)

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Đã có lỗi xảy ra')

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))

  // index.css đổi màu nền/chữ theo thuộc tính data-theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  /* ── thông báo ── */
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showNotice = useCallback((n: Notice) => {
    setNotice(n)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(null), 6000)
  }, [])
  const dismissNotice = () => setNotice(null)

  /* ── phiên đăng nhập ── */
  const [user, setUser] = useState<User | null>(getStoredUser)

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null)
      showNotice({ type: 'error', text: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' })
    })
    return () => setUnauthorizedHandler(null)
  }, [showNotice])

  async function loginUser(identifier: string, password: string, rememberMe: boolean) {
    setUser(await apiLogin(identifier, password, rememberMe))
  }

  async function logoutUser() {
    await apiLogout()
    setUser(null)
  }

  /* ── thiết bị + dữ liệu realtime ── */
  const [devices, setDevices] = useState<Device[]>([])
  const [pendingDevices, setPendingDevices] = useState<Record<number, boolean>>({})
  const [liveSeries, setLiveSeries] = useState<ChartSeriesPoint[]>([])
  const [windSeries, setWindSeries] = useState<WindPoint[]>([])
  const [isLive, setIsLive] = useState(true)
  const isLiveRef = useRef(isLive)
  const [streamConnected, setStreamConnected] = useState(false)
  const [mqttConnected, setMqttConnected] = useState<boolean | null>(null)
  const [lastDataAt, setLastDataAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [actionsVersion, setActionsVersion] = useState(0)

  const userId = user?.user_id ?? null

  // Đồng hồ để tính "mất tín hiệu" khi thiết bị ngừng gửi
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])

  const loadLiveSeries = useCallback(() => {
    fetchLiveSeries(LIVE_POINTS)
      .then(setLiveSeries)
      .catch(() => {
        /* lỗi kết nối đã được báo qua trạng thái SSE */
      })
  }, [])

  // Đăng nhập xong: tải dữ liệu ban đầu và mở kênh SSE; đăng xuất thì dọn sạch
  useEffect(() => {
    if (userId === null) {
      setDevices([])
      setLiveSeries([])
      setWindSeries([])
      setStreamConnected(false)
      setMqttConnected(null)
      setLastDataAt(null)
      return
    }
    let cancelled = false
    fetchMe()
      .then((u) => !cancelled && setUser(u))
      .catch(() => {})
    fetchDevices()
      .then((d) => !cancelled && setDevices(d))
      .catch((e) => !cancelled && showNotice({ type: 'error', text: errorText(e) }))
    fetchDashboardStats()
      .then((s) => {
        if (cancelled) return
        setMqttConnected(s.mqtt_connected)
        if (s.last_data_at) setLastDataAt(Date.parse(s.last_data_at))
      })
      .catch(() => {})

    const close = openStream({
      onConnectionChange: setStreamConnected,
      onSensorData: (e) => {
        setLastDataAt(Date.parse(e.recorded_at) || Date.now())
        if (!isLiveRef.current) return
        setLiveSeries((prev) => {
          if (prev.length && prev[prev.length - 1].time === e.point.time) return prev
          return [...prev, e.point].slice(-LIVE_POINTS)
        })
      },
      onDeviceState: (d) => setDevices((prev) => prev.map((x) => (x.device_id === d.device_id ? d : x))),
      onDeviceAction: () => setActionsVersion((v) => v + 1),
      onMqttStatus: (s) => setMqttConnected(s.connected),
    })
    const unsubscribeWind = subscribeWind((p) => {
      if (!isLiveRef.current) return
      setWindSeries((prev) => [...prev, p].slice(-LIVE_POINTS))
    })
    return () => {
      cancelled = true
      close()
      unsubscribeWind()
    }
  }, [userId, showNotice])

  // Tạm dừng thì đóng băng biểu đồ; bật lại thì tải N điểm mới nhất
  useEffect(() => {
    isLiveRef.current = isLive
    if (isLive && userId !== null) {
      loadLiveSeries()
      fetchWindLive(LIVE_POINTS).then(setWindSeries).catch(() => {})
    }
  }, [isLive, userId, loadLiveSeries])

  function toggleLed(deviceId: number) {
    const device = devices.find((d) => d.device_id === deviceId)
    if (!device || pendingDevices[deviceId]) return
    const next = device.current_state === 'ON' ? 'OFF' : 'ON'
    setPendingDevices((p) => ({ ...p, [deviceId]: true }))
    controlDevice(deviceId, next)
      .then((res) => {
        setDevices((prev) =>
          prev.map((d) =>
            d.device_id === deviceId
              ? {
                  ...d,
                  current_state: res.current_state ?? next,
                  brightness: res.current_brightness ?? d.brightness,
                  mode: res.mode ?? d.mode,
                }
              : d
          )
        )
      })
      .catch((e) => {
        const text =
          e instanceof ApiError && e.status === 408
            ? `${device.device_name}: thiết bị không phản hồi trong 5 giây. Kiểm tra ESP8266 và broker MQTT rồi thử lại.`
            : `${device.device_name}: ${errorText(e)}`
        showNotice({ type: 'error', text })
      })
      .finally(() => setPendingDevices((p) => ({ ...p, [deviceId]: false })))
  }

  const [range, setRange] = useState<RangeOption>('today')
  const [sensorType, setSensorType] = useState<SensorTypeOption>('all')

  const [historySearch, setHistorySearch] = useState('')
  const [historyDevFilter, setHistoryDevFilter] = useState('all')
  const [historyActFilter, setHistoryActFilter] = useState('all')
  const [historyLimit, setHistoryLimit] = useState(25)
  const [historyPage, setHistoryPage] = useState(1)

  const deviceOnline = lastDataAt !== null && now - lastDataAt < OFFLINE_AFTER_MS

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        user,
        loginUser,
        logoutUser,
        devices,
        pendingDevices,
        toggleLed,
        notice,
        dismissNotice,
        range,
        setRange,
        sensorType,
        setSensorType,
        isLive,
        setIsLive,
        liveSeries,
        windSeries,
        streamConnected,
        mqttConnected,
        deviceOnline,
        actionsVersion,
        historySearch,
        setHistorySearch,
        historyDevFilter,
        setHistoryDevFilter,
        historyActFilter,
        setHistoryActFilter,
        historyLimit,
        setHistoryLimit,
        historyPage,
        setHistoryPage,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

export function useAppContext() {
  const context = useContext(AppContext)
  if (!context) {
    throw new Error('useAppContext must be used within an AppProvider')
  }
  return context
}
