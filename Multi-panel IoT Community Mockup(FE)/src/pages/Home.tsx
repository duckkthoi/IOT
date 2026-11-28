import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { CYAN, YELLOW, VIOLET, GLASS, GLASS_BDR, MONO, PageLayout } from '../components/shared'
import { useAppContext } from '../context/AppContext'
import { WIND_SENSOR } from '../services/mockWindApi'

type SensorKey = 'temperature' | 'light' | 'humidity' | 'wind'
type ChartPoint = { time: string } & Partial<Record<SensorKey, number | null>>

interface SensorDef {
  key: SensorKey
  title: string
  icon: string
  unit: string
  lightColor: string
  darkColor: string
  decimals: number
  domain: [(min: number) => number, (max: number) => number]
}

const SENSORS: SensorDef[] = [
  {
    key: 'temperature',
    title: 'Nhiệt độ',
    icon: '🌡️',
    unit: '°C',
    lightColor: '#0284c7',
    darkColor: CYAN,
    decimals: 1,
    domain: [(min) => Math.floor(min - 1), (max) => Math.ceil(max + 1)],
  },
  {
    key: 'light',
    title: 'Ánh sáng',
    icon: '☀️',
    // Lux ước lượng: backend đổi ADC thô của quang trở = 1000 * ((1023 - ADC) / 1023)^2
    unit: 'lux',
    lightColor: '#d97706',
    darkColor: YELLOW,
    decimals: 0,
    domain: [(min) => Math.max(0, Math.floor((min - 20) / 10) * 10), (max) => Math.ceil((max + 20) / 10) * 10],
  },
  {
    key: 'humidity',
    title: 'Độ ẩm',
    icon: '💧',
    unit: '%',
    lightColor: '#7c3aed',
    darkColor: VIOLET,
    decimals: 0,
    domain: [(min) => Math.max(0, Math.floor(min - 3)), (max) => Math.min(100, Math.ceil(max + 3))],
  },
  {
    key: 'wind',
    title: 'Tốc độ gió',
    icon: '🌬️',
    unit: WIND_SENSOR.unit,
    lightColor: '#059669',
    darkColor: '#34d399',
    decimals: 1,
    domain: [(min) => Math.max(0, Math.floor(min - 1)), (max) => Math.ceil(max + 1)],
  },
]

// Lề trái âm để biểu đồ sát mép; nhãn trục Y từ 3 chữ số (vd. lux 100-1000) cần chừa thêm chỗ kẻo bị cắt
function yAxisLeftMargin(data: ChartPoint[], key: SensorKey) {
  const max = data.reduce((m, p) => Math.max(m, Math.abs(p[key] ?? 0)), 0)
  const digits = String(Math.ceil(max + 20)).length
  return digits >= 4 ? 0 : digits === 3 ? -10 : -18
}

// Mỗi đèn một màu riêng (đỏ, vàng, xanh dương, xanh lá)
const LED_COLORS: { light: string; dark: string }[] = [
  { light: '#dc2626', dark: '#ff5c5c' },
  { light: '#d97706', dark: '#ffc93c' },
  { light: '#2563eb', dark: '#4da3ff' },
  { light: '#16a34a', dark: '#4ade80' },
]

/* ── khung chung cho các box ── */
function useCardStyle() {
  const { theme } = useAppContext()
  const isLight = theme === 'light'
  return {
    isLight,
    card: {
      background: isLight ? '#ffffff' : 'rgba(12,28,42,0.72)',
      backdropFilter: 'blur(18px)',
      border: `1px solid ${isLight ? '#e2e8f0' : 'rgba(0,200,210,0.14)'}`,
      borderRadius: 12,
      boxShadow: isLight ? '0 4px 16px rgba(0,0,0,0.03)' : 'none',
      minHeight: 0,
      minWidth: 0,
      boxSizing: 'border-box',
    } as React.CSSProperties,
  }
}

function SensorTooltip({
  active,
  payload,
  label,
  unit,
  color,
  title,
}: {
  active?: boolean
  payload?: Array<{ value: number }>
  label?: string
  unit: string
  color: string
  title: string
}) {
  const { theme } = useAppContext()
  const isLight = theme === 'light'
  if (!active || !payload || !payload.length) return null
  return (
    <div
      style={{
        background: isLight ? '#ffffff' : '#0b1e2c',
        border: `1px solid ${isLight ? '#e2e8f0' : GLASS_BDR}`,
        borderRadius: 8,
        padding: '6px 10px',
        boxShadow: isLight ? '0 6px 20px rgba(0,0,0,0.08)' : '0 8px 24px rgba(0,0,0,0.6)',
        fontSize: 11,
      }}
    >
      <div style={{ color: isLight ? '#64748b' : 'rgba(180,210,220,0.7)', fontWeight: 600, marginBottom: 3, fontSize: 10 }}>
        Thời gian: {label}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ width: 7, height: 7, borderRadius: '50%', background: color, boxShadow: `0 0 6px ${color}` }} />
        <span style={{ color: isLight ? '#334155' : 'rgba(220,240,245,0.75)' }}>{title}:</span>
        <span style={{ color, fontWeight: 700, fontFamily: MONO, marginLeft: 'auto' }}>
          {payload[0].value} {unit}
        </span>
      </div>
    </div>
  )
}

/* ── nửa trên: biểu đồ realtime ── */
function SensorChartCard({ def, data }: { def: SensorDef; data: ChartPoint[] }) {
  const { theme } = useAppContext()
  const { isLight, card } = useCardStyle()
  const color = isLight ? def.lightColor : def.darkColor
  const hasData = data.some((p) => p[def.key] != null)

  return (
    <div style={{ ...card, borderTop: `3px solid ${color}`, padding: '10px 12px 6px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 15 }}>{def.icon}</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: isLight ? '#1e293b' : '#f1f5f9',
              textTransform: 'uppercase',
              letterSpacing: 0.5,
            }}
          >
            {def.title}
          </span>
          <span style={{ fontSize: 10, fontWeight: 700, color, fontFamily: MONO }}>({def.unit})</span>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0 }}>
        {!hasData ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: isLight ? '#94a3b8' : 'rgba(220,240,245,0.35)',
              fontSize: 11,
            }}
          >
            Không có dữ liệu
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart key={`chart-${def.key}-${theme}`} data={data} margin={{ top: 6, right: 8, bottom: 0, left: yAxisLeftMargin(data, def.key) }}>
              <defs>
                <linearGradient id={`grad-${def.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.25} />
                  <stop offset="95%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={isLight ? '#f1f5f9' : 'rgba(0,229,255,0.06)'} strokeDasharray="3 3" />
              <XAxis
                dataKey="time"
                tick={{ fill: isLight ? '#64748b' : 'rgba(180,210,220,0.45)', fontSize: 9 }}
                axisLine={{ stroke: isLight ? '#e2e8f0' : 'rgba(0,229,255,0.12)' }}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                domain={def.domain}
                allowDecimals={false}
                tick={{ fill: color, fontSize: 9, fontWeight: 600, fontFamily: MONO }}
                axisLine={false}
                tickLine={false}
                width={38}
              />
              <Tooltip content={<SensorTooltip unit={def.unit} color={color} title={def.title} />} />
              <Area
                type="monotone"
                dataKey={def.key}
                stroke={color}
                strokeWidth={2.2}
                fill={`url(#grad-${def.key})`}
                dot={{ r: 2, fill: color }}
                activeDot={{ r: 5, fill: '#fff', stroke: color, strokeWidth: 2 }}
                isAnimationActive={false}
                connectNulls
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}

/* ── nửa dưới trái: giá trị gần nhất ── */
function LatestValueCard({ def, value, time }: { def: SensorDef; value: number | null | undefined; time?: string }) {
  const { isLight, card } = useCardStyle()
  const color = isLight ? def.lightColor : def.darkColor
  const shown = value != null ? Number(value).toFixed(def.decimals) : '--'

  return (
    <div
      style={{
        ...card,
        borderLeft: `4px solid ${color}`,
        padding: '10px 14px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: isLight ? `${color}0a` : card.background,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 16 }}>{def.icon}</span>
          <span style={{ fontSize: 11, fontWeight: 700, color: isLight ? '#334155' : '#e2e8f0', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            {def.title}
          </span>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
        <span style={{ fontSize: 'clamp(22px, 3.2vw, 36px)', fontWeight: 800, color, fontFamily: MONO, letterSpacing: -0.5, lineHeight: 1 }}>
          {shown}
        </span>
        <span style={{ fontSize: 13, fontWeight: 700, color }}>{def.unit}</span>
      </div>
      <div style={{ fontSize: 10, color: isLight ? '#94a3b8' : 'rgba(180,210,220,0.45)', fontFamily: MONO }}>
        {time ? `Cập nhật ${time}` : 'Chưa có dữ liệu'}
      </div>
    </div>
  )
}

/* ── nửa dưới phải: công tắc LED ── */
function LedSwitchCard({
  label,
  code,
  isOn,
  busy,
  onToggle,
  color,
}: {
  label: string
  code: string
  isOn: boolean
  busy?: boolean
  onToggle: () => void
  color: { light: string; dark: string }
}) {
  const { isLight, card } = useCardStyle()
  const activeColor = isLight ? color.light : color.dark

  return (
    <div
      onClick={onToggle}
      role="button"
      aria-pressed={isOn}
      aria-busy={busy}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggle()
        }
      }}
      style={{
        ...card,
        background: isLight ? (isOn ? activeColor + '10' : '#ffffff') : isOn ? 'rgba(10,26,38,0.85)' : 'rgba(8,18,28,0.65)',
        border: `1px solid ${isOn ? activeColor + (isLight ? '44' : '55') : isLight ? '#e2e8f0' : 'rgba(255,255,255,0.08)'}`,
        padding: '10px 14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        cursor: busy ? 'progress' : 'pointer',
        opacity: busy ? 0.7 : 1,
        transition: 'all .2s ease',
        boxShadow: isOn ? (isLight ? `0 2px 10px ${activeColor}20` : `0 0 16px ${activeColor}22`) : 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div
          style={{
            width: 12,
            height: 12,
            flexShrink: 0,
            borderRadius: '50%',
            background: isOn ? activeColor : isLight ? '#cbd5e1' : 'rgba(255,255,255,0.2)',
            boxShadow: isOn ? `0 0 10px ${activeColor}` : 'none',
            transition: 'all .25s ease',
          }}
        />
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: isLight ? (isOn ? '#0f172a' : '#64748b') : isOn ? '#eef6f8' : 'rgba(180,210,220,0.5)',
              letterSpacing: -0.2,
            }}
          >
            {label}
          </div>
          <div style={{ fontSize: 10, fontFamily: MONO, color: isLight ? '#94a3b8' : 'rgba(180,210,220,0.3)', marginTop: 1 }}>
            {busy ? 'Đang chờ thiết bị...' : `${code} · ${isOn ? 'BẬT' : 'TẮT'}`}
          </div>
        </div>
      </div>

      <div
        style={{
          width: 44,
          height: 24,
          borderRadius: 12,
          background: isOn ? activeColor : isLight ? '#e2e8f0' : 'rgba(255,255,255,0.14)',
          position: 'relative',
          transition: 'background .25s ease',
          boxShadow: isOn ? `0 0 10px ${activeColor}55` : 'none',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: '#ffffff',
            position: 'absolute',
            top: 3,
            left: isOn ? 23 : 3,
            transition: 'left .2s cubic-bezier(0.4, 0, 0.2, 1)',
            boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
          }}
        />
      </div>
    </div>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  const { theme } = useAppContext()
  const isLight = theme === 'light'
  return (
    <div
      style={{
        background: isLight ? '#ffffff' : GLASS,
        backdropFilter: 'blur(20px)',
        border: `1px solid ${isLight ? '#e2e8f0' : GLASS_BDR}`,
        borderRadius: 12,
        padding: '10px 12px 12px',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        minWidth: 0,
        boxShadow: isLight ? '0 1px 3px rgba(0,0,0,0.04)' : 'none',
      }}
    >
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          color: isLight ? '#64748b' : 'rgba(180,210,220,0.38)',
          letterSpacing: 1,
          textTransform: 'uppercase',
          marginBottom: 8,
        }}
      >
        {title}
      </div>
      {children}
    </div>
  )
}

const GRID_2X2: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gridTemplateRows: 'repeat(2, minmax(0, 1fr))',
  gap: 10,
  flex: 1,
  minHeight: 0,
}

export default function Home() {
  const { theme, devices, pendingDevices, toggleLed, liveSeries, windSeries } = useAppContext()
  const isLight = theme === 'light'

  const dataFor = (key: SensorKey): ChartPoint[] => (key === 'wind' ? windSeries : liveSeries)

  // Giá trị gần nhất: điểm cuối có giá trị của từng cảm biến
  const latestOf = (key: SensorKey) => {
    const series = dataFor(key)
    for (let i = series.length - 1; i >= 0; i--) {
      const v = series[i][key]
      if (v != null) return { value: v, time: series[i].time }
    }
    return { value: null, time: undefined }
  }

  return (
    <PageLayout
      title="Trang chủ"
      contentStyle={{
        padding: 14,
        boxSizing: 'border-box',
        height: 'calc(100vh - 50px)',
        display: 'grid',
        // Hai nửa trên/dưới bằng nhau; màn hình thấp thì giữ chiều cao tối thiểu và cho cuộn
        gridTemplateRows: 'minmax(380px, 1fr) minmax(300px, 1fr)',
        gap: 14,
        background: isLight
          ? '#f8fafc'
          : 'radial-gradient(ellipse 70% 50% at 10% 0%, rgba(0,80,100,0.12) 0%, transparent 60%)',
      }}
    >
      {/* ── Nửa trên: 4 biểu đồ realtime (2 hàng × 2 cột) ── */}
      <div style={{ ...GRID_2X2, gap: 12 }}>
        {SENSORS.map((def) => (
          <SensorChartCard key={def.key} def={def} data={dataFor(def.key)} />
        ))}
      </div>

      {/* ── Nửa dưới: trái = giá trị gần nhất, phải = công tắc LED ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14, minHeight: 0 }}>
        <Panel title="Giá trị cảm biến gần nhất">
          <div style={GRID_2X2}>
            {SENSORS.map((def) => {
              const { value, time } = latestOf(def.key)
              return <LatestValueCard key={def.key} def={def} value={value} time={time} />
            })}
          </div>
        </Panel>

        <Panel title="Điều khiển công tắc LED">
          {devices.length === 0 ? (
            <div style={{ fontSize: 12, color: isLight ? '#94a3b8' : 'rgba(220,240,245,0.4)' }}>
              Đang tải danh sách thiết bị...
            </div>
          ) : (
            <div style={GRID_2X2}>
              {devices.slice(0, 4).map((d, i) => (
                <LedSwitchCard
                  key={d.device_code}
                  label={d.device_name}
                  code={d.device_code}
                  isOn={d.current_state === 'ON'}
                  busy={pendingDevices[d.device_id]}
                  onToggle={() => toggleLed(d.device_id)}
                  color={LED_COLORS[i % LED_COLORS.length]}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </PageLayout>
  )
}
