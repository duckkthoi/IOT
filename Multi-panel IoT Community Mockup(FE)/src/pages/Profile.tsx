import {
  CYAN,
  CORAL,
  YELLOW,
  GREEN,
  GLASS_BDR,
  AVATAR_URL,
  MONO,
  PageLayout,
} from "../components/shared"
import { useEffect, useState } from "react"
import { DashboardStats, fetchDashboardStats } from "../services/api"
import { useAppContext } from "../context/AppContext"

// Swagger UI của backend (cùng máy chủ, cổng 3000)
const SWAGGER_URL = `${window.location.protocol}//${window.location.hostname}:3000/swagger-ui.html`

function GlassTile({
  title,
  icon,
  children,
}: {
  title: string
  icon: string
  children: React.ReactNode
}) {
  const { theme } = useAppContext()
  const isLight = theme === "light"
  return (
    <div
      style={{
        background: isLight ? "#f8fafc" : "rgba(8,20,32,0.70)",
        backdropFilter: "blur(16px)",
        border: `1px solid ${isLight ? "#e2e8f0" : "rgba(0,200,210,0.13)"}`,
        borderTop: `2px solid ${isLight ? "#0284c7" : CYAN}`,
        borderRadius: 10,
        padding: "12px 14px",
        flex: 1,
        boxShadow: isLight ? "0 1px 2px rgba(0,0,0,0.03)" : "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 7,
          marginBottom: 12,
        }}
      >
        <span style={{ fontSize: 15 }}>{icon}</span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: isLight ? "#0284c7" : CYAN,
            letterSpacing: 0.5,
          }}
        >
          {title}
        </span>
      </div>
      {children}
    </div>
  )
}

function InfoRow({
  label,
  value,
  href,
  color,
}: {
  label: string
  value: string
  href?: string
  color?: string
}) {
  const { theme } = useAppContext()
  const isLight = theme === "light"
  return (
    <div style={{ marginBottom: 9 }}>
      <div
        style={{
          fontSize: 9,
          fontWeight: 700,
          color: isLight ? "#64748b" : "rgba(180,210,220,0.38)",
          letterSpacing: 0.8,
          textTransform: "uppercase",
          marginBottom: 2,
        }}
      >
        {label}
      </div>
      {href ? (
        <a
          href={href}
          target={href.startsWith("http") ? "_blank" : undefined}
          rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
          style={{
            fontSize: 12,
            color: color ?? (isLight ? "#0284c7" : CYAN),
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          {value}
        </a>
      ) : (
        <span
          style={{
            fontSize: 12,
            color: color ?? (isLight ? "#1e293b" : "#eef6f8"),
            fontWeight: 500,
          }}
        >
          {value}
        </span>
      )}
    </div>
  )
}

export default function Profile() {
  const { theme, user, actionsVersion } = useAppContext()
  const isLight = theme === "light"
  const fullName = user?.full_name || user?.username || ""
  const roleLabel = user?.role === "admin" ? "Quản trị viên" : "Người dùng"

  // GET /api/dashboard/stats - làm mới mỗi 10 giây và khi có lệnh điều khiển mới
  const [stats, setStats] = useState<DashboardStats | null>(null)
  useEffect(() => {
    let cancelled = false
    const load = () =>
      fetchDashboardStats()
        .then((s) => !cancelled && setStats(s))
        .catch(() => {})
    load()
    const t = setInterval(load, 10_000)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [actionsVersion])
  const fmt = (n: number | undefined) => (n === undefined ? "--" : n.toLocaleString("vi-VN"))

  return (
    <PageLayout title="Thông tin cá nhân" contentStyle={{ padding: 16 }}>
      <div
        style={{
          background: isLight ? "#ffffff" : "rgba(10,22,36,0.78)",
          backdropFilter: "blur(28px)",
          border: `1px solid ${isLight ? "#e2e8f0" : GLASS_BDR}`,
          borderRadius: 14,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
          boxShadow: isLight ? "0 1px 3px rgba(0,0,0,0.04)" : "none",
        }}
      >
        {/* header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                color: isLight ? "#0f172a" : "#eef6f8",
                letterSpacing: -0.5,
                marginBottom: 3,
              }}
            >
              {fullName}
            </div>
            <div style={{ fontSize: 12, color: isLight ? "#0284c7" : CYAN, marginBottom: 8, fontWeight: 600 }}>
              Sinh viên CNTT · {roleLabel}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {[
                "IoT",
                "Embedded Systems",
                "React",
                "Spring Boot",
                "MQTT",
              ].map((t) => (
                <span
                  key={t}
                  style={{
                    background: isLight ? "#e0f2fe" : "rgba(0,229,255,0.08)",
                    border: `1px solid ${isLight ? "#bae6fd" : "rgba(0,229,255,0.20)"}`,
                    borderRadius: 4,
                    padding: "2px 8px",
                    fontSize: 9,
                    fontWeight: 700,
                    color: isLight ? "#0284c7" : CYAN,
                    textTransform: "uppercase",
                    letterSpacing: 0.5,
                  }}
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
          {/* photo */}
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 12,
              overflow: "hidden",
              flexShrink: 0,
              border: `2px solid ${isLight ? "#0284c7" : CYAN}`,
              boxShadow: isLight
                ? "0 4px 12px rgba(2,132,199,0.2)"
                : `0 0 24px rgba(0,229,255,0.22), 0 4px 20px rgba(0,0,0,0.5)`,
              background: isLight ? "#e0f2fe" : "#0d3040",
            }}
          >
            <img
              src={user?.avatar_url || AVATAR_URL}
              alt={fullName}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "top",
              }}
            />
          </div>
        </div>

        <div
          style={{
            height: 1,
            background: isLight
              ? "#e2e8f0"
              : `linear-gradient(90deg,${CYAN}33,transparent)`,
          }}
        />

        {/* three tiles */}
        <div style={{ display: "flex", gap: 10 }}>
          <GlassTile title="Cá nhân" icon="👤">
            <InfoRow label="Họ và Tên" value={fullName} />
            <InfoRow
              label="Mã sinh viên"
              value={user?.student_code || "--"}
              color={isLight ? "#d97706" : "rgba(240,192,64,0.9)"}
            />
            <InfoRow label="Khoa" value="Công nghệ thông tin" />
            <InfoRow label="Năm học" value="2026 – 2027" />
            <InfoRow label="Vai trò" value={roleLabel} color={isLight ? "#dc2626" : CORAL} />
          </GlassTile>

          <GlassTile title="Liên hệ" icon="🔗">
            <InfoRow
              label="Email"
              value={user?.email || "--"}
              href={user?.email ? `mailto:${user.email}` : undefined}
              color={isLight ? "#0284c7" : CYAN}
            />
            <InfoRow
              label="Github"
              value="github.com/duckkthoi/IOT"
              href="https://github.com/duckkthoi/IOT"
              color={isLight ? "#0284c7" : CYAN}
            />
            <InfoRow
              label="Figma"
              value="figma.com/@minhduc"
              href="#"
              color={isLight ? "#7c3aed" : "#b07aff"}
            />
            <InfoRow
              label="Postman"
              value="minhduc.dev"
              href="#"
              color={isLight ? "#dc2626" : CORAL}
            />
          </GlassTile>

          <GlassTile title="Dự án" icon="⚡">
            <InfoRow label="Tên dự án" value="IoT Community Hub" />
            <InfoRow
              label="API Document"
              value="Xem tài liệu API →"
              href={SWAGGER_URL}
              color={isLight ? "#0284c7" : CYAN}
            />
            <InfoRow label="Phiên bản" value="v2.4.1" color={isLight ? "#d97706" : YELLOW} />
            <InfoRow label="Ngày cập nhật" value="16/08/2026" />
            <InfoRow
              label="Trạng thái"
              value="● Đang hoạt động"
              color={isLight ? "#16a34a" : GREEN}
            />
          </GlassTile>
        </div>

        {/* stats */}
        <div style={{ display: "flex", gap: 8 }}>
          {[
            { l: "Thiết bị kết nối", v: fmt(stats?.devices_active), c: isLight ? "#0284c7" : CYAN },
            { l: "Dữ liệu hôm nay", v: fmt(stats?.records_today), c: isLight ? "#d97706" : YELLOW },
            { l: "Cảnh báo hôm nay", v: fmt(stats?.warnings_today), c: isLight ? "#dc2626" : CORAL },
            { l: "Uptime hôm nay", v: stats ? `${stats.uptime_percent}%` : "--", c: isLight ? "#16a34a" : GREEN },
          ].map((s) => (
            <div
              key={s.l}
              style={{
                flex: 1,
                background: isLight ? "#f8fafc" : "rgba(6,16,26,0.70)",
                border: `1px solid ${isLight ? "#e2e8f0" : "rgba(0,200,210,0.10)"}`,
                borderRadius: 9,
                padding: "9px 12px",
                textAlign: "center",
                boxShadow: isLight ? "0 1px 2px rgba(0,0,0,0.02)" : "none",
              }}
            >
              <div
                style={{
                  fontSize: 20,
                  fontWeight: 800,
                  color: s.c,
                  fontFamily: MONO,
                  marginBottom: 2,
                }}
              >
                {s.v}
              </div>
              <div
                style={{
                  fontSize: 9,
                  color: isLight ? "#64748b" : "rgba(180,210,220,0.38)",
                  textTransform: "uppercase",
                  letterSpacing: 0.7,
                  fontWeight: 600,
                }}
              >
                {s.l}
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageLayout>
  )
}
