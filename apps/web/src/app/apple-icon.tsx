import { ImageResponse } from "next/og"

export const size = { width: 180, height: 180 }
export const contentType = "image/png"

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#121413", display: "flex", position: "relative" }}>
        <div style={{ position: "absolute", left: 42, top: 50, width: 74, height: 74, borderRadius: 999, border: "20px solid #ffffff" }} />
        <div style={{ position: "absolute", left: 117, top: 112, width: 30, height: 30, borderRadius: 999, background: "#e0407b" }} />
      </div>
    ),
    size,
  )
}
