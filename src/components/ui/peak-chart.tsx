"use client"

// Peak Chart by Louis Studios — adapted for responsive width & height in EstateCall CRM.

import * as React from "react"

/* Reference card geometry (540 units wide, 696 tall). */
const CW = 540
const CH = 696
const CR = 56
const HN = CH / CW
const BX = 0.32 * CW
const BY = 0.16 * CW

/* The glow field, measured from the reference and fitted as painted layers: a blue fill, soft black
   shades that carve the dark middle, hazes, then three inner rims pushed up from the bottom edge. */
const FIELD_FILL = "#1678ff"
const FIELD_SHADES = [
  { shape: [0.4748, 0.8152, 0.7509, 0.8801, 0.7026], color: "#000000", opacity: 1.0000 },
  { shape: [0.3741, 0.2723, 0.7371, 0.3009, 0.1168], color: "#020000", opacity: 1.0000 },
  { shape: [0.7846, 0.0251, 0.3833, 0.1301, -0.5566], color: "#2e85ff", opacity: 0.4756 },
  { shape: [0.6206, -0.2018, 0.1282, 0.5909, 0.2754], color: "#3584ff", opacity: 0.3146 },
  { shape: [0.6000, 1.2391, 0.8270, 0.2111, -1.6357], color: "#000d1e", opacity: 1.0000 },
  { shape: [0.0964, 0.5388, 1000.0000, 0.1285, 0.5421], color: "#000005", opacity: 0.2298 },
]
const FIELD_RIMS = [
  { shape: [0.1207, -0.0365, 0.0492], color: "#2667ff", opacity: 1.0000 },
  { shape: [0.0667, -0.0166, 0.0176], color: "#467dff", opacity: 1.0000 },
  { shape: [0.0370, -0.0134, 0.0154], color: "#c2ffff", opacity: 0.8091 },
]
const HALO = { cx: 0.4996, cy: 0.6438, sx: 0.2498, sy: 0.2433, opacity: 0.845, color: "#0e50ff" }
const BREATH_GAIN = 0.42
const GRAIN = 1.7
const BACKDROP = "#08101a"

/* Legacy plot frame and marks (540x696 card space). */
const PLOT_X0 = 20.29
const PLOT_X1 = 503.69
const PLOT_TOP = 158.49
const PLOT_BOTTOM = 385.28
const LINE_W = 7.1
const LINE_COLOR = "#6496e2"
const LINE_FALLOFF = 108
const LINE_POWER = 1.44
const LINE_CENTER = 12
const DOT_R = 13
const DOT_DX = 8
const DOT_DY = 2.6
const GRID_DX = 40.64
const GRID_DY = 40.07
const GRID_Y0 = 468.7
const GRID_COLOR = "#5a87e1"
const GRID_ALPHA = 0.23

/* Timeline (seconds). */
const T_GRID = 0.9
const T_DRAW0 = 0.25
const T_DRAW = 2.1
const T_NUM0 = 1.0
const T_NUM = 1.7
const T_ARROW = 2.65
const T_REST = 3.3
const T_BREATH = 4.6
const T_MORPH = 0.75

/* The accent the artwork is drawn in; any other accent hue-shifts the canvas. */
const BASE_ACCENT = "#4f8ef7"
const DOT_TOP = "#2680ff"
const DOT_MID = "#75aafa"
const DOT_BOTTOM = "#d0e4fd"
const DOT_GLOW = "#287dff"
const PULSE_COLOR = "#78afff"

const MONTH_DATA = [60, 75, 91, 110, 120, 122, 116, 106, 96, 89, 88, 95, 112, 150, 339, 384, 400, 388, 318, 240, 182, 146, 126, 117, 115, 117, 121, 127, 134, 143]
const SERIES: Record<string, { data: number[]; labels: string[] }> = {
  Weekly: { data: [128, 152, 141, 226, 384, 262, 214], labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] },
  Monthly: { data: MONTH_DATA, labels: MONTH_DATA.map((_, i) => `Day ${i + 1}`) },
  Yearly: {
    data: [92, 108, 104, 146, 171, 158, 214, 246, 231, 397, 322, 288],
    labels: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  },
}

export interface PeakChartProps {
  /** Series drawn as the line, oldest first. Leave it out to use the built-in demo series for each period. Changing it morphs the line. */
  data?: number[]
  /** Optional point labels for the hover readout, one per data point (for example dates). */
  labels?: string[]
  /** Headline number. It counts up from zero when the card is revealed and re-tweens when it changes. */
  value?: number
  /** Text drawn right after the headline number. */
  valueSuffix?: string
  /** Decimal places for the headline number. */
  decimals?: number
  /** Small label above the headline number. */
  title?: string
  /** Caption below the headline number. */
  caption?: string
  /** Status text in the top-left corner. */
  updatedText?: string
  /** Direction of the small trend arrow beside the number: green up, red down, or hidden. */
  trend?: "up" | "down" | "none"
  /** Options listed in the period dropdown. */
  periods?: string[]
  /** Selected period (controlled). Pair it with onPeriodChange. */
  period?: string
  /** Initially selected period when uncontrolled. */
  defaultPeriod?: string
  /** Called with the period the user picked from the dropdown. Swap `data` here to show that period. */
  onPeriodChange?: (period: string) => void
  /** Glow colour. The glow, grid, line and dot are hue-shifted to it; the default is the reference blue. */
  accent?: string
  /** Card width in pixels. */
  width?: number
  /** Optional explicit card height in pixels. When omitted, height follows the classic 540:696 card ratio. */
  height?: number
  /** Optional explicit corner radius in pixels. */
  borderRadius?: number
  /** Paint outer ambient halo bleed outside the card bounds. Defaults to true in classic mode, false when explicit height is provided. */
  halo?: boolean
  /** Seconds per reveal cycle. 0 plays the reveal once when the card scrolls into view, then rests with a slow glow breath. */
  loop?: number
  /** Paint the grainy near-black navy backdrop and centre the card in the parent (fills the parent box). */
  backdrop?: boolean
  /** Formats the hover readout value. Defaults to the rounded value plus valueSuffix. */
  formatValue?: (value: number) => string
  /** Font stack for every label. The default is the system UI face, widened where the platform allows. */
  font?: string
  /** Extra class name on the outer element. */
  className?: string
  /** Extra inline styles on the outer element. */
  style?: React.CSSProperties
}

/* ---------- maths ---------- */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}
const easeInOut = (x: number) => {
  const t = clamp01(x)
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3)
const backOut = (x: number) => {
  const t = clamp01(x)
  const c = 1.9
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}
function erf(x: number) {
  const s = x < 0 ? -1 : 1
  const a = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * a)
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a)
  return s * y
}
const phi = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2))

/** Signed distance to a rounded rectangle [0..w] x [0..h] with corner radius r (negative inside). */
function sdfRect(x: number, y: number, w: number, h: number, r: number) {
  const qx = Math.abs(x - w / 2) - (w / 2 - r)
  const qy = Math.abs(y - h / 2) - (h / 2 - r)
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function rgbOf(color: string): [number, number, number] {
  const c = color.trim()
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f])/i.exec(c)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map((d) => d + d).join("") : hex[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c)
  return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0]
}
const rgba = (color: string, a: number) => `rgba(${rgbOf(color).join(",")},${a.toFixed(4)})`

/** Hue (degrees) and HSL saturation (0..1) of a hex or rgb() colour. */
function hslOf(color: string): [number, number] | null {
  if (!/^\s*(#|rgb)/i.test(color)) return null
  const [r, g, b] = rgbOf(color).map((v) => v / 255)
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
  const l = (mx + mn) / 2
  const d = mx - mn
  if (d === 0) return [0, 0]
  const sat = d / (1 - Math.abs(2 * l - 1))
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(h * 60 + 360) % 360, sat]
}

/* ---------- static layers ---------- */

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas")
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

/** Paints the card glow at `(wPx, hPx)` with corner radius `rPx`: resting field + brighter breath layer. */
function buildField(wPx: number, hPx: number, rPx: number, seed: number) {
  const w = Math.max(2, Math.round(wPx))
  const h = Math.max(2, Math.round(hPx))
  const r = Math.min(rPx, w / 2, h / 2)
  const rest = makeCanvas(w, h)
  const lift = makeCanvas(w, h)
  const c1 = rest.getContext("2d")!
  const c2 = lift.getContext("2d")!
  const i1 = c1.createImageData(w, h)
  const i2 = c2.createImageData(w, h)
  const d1 = i1.data
  const d2 = i2.data
  const rand = rng(seed)
  const fill = rgbOf(FIELD_FILL)
  const shades = FIELD_SHADES.map(({ shape: [cx, cy, sx, sy, th], color, opacity }) => ({
    cx, cy, isx: 1 / Math.abs(sx), isy: 1 / Math.abs(sy), c: Math.cos(th), s: Math.sin(th), rgb: rgbOf(color), a: opacity,
  }))
  const rimUnit = Math.min(w, h / HN)
  const rims = FIELD_RIMS.map(({ shape: [off, sp, sg], color, opacity }) => ({
    offPx: off * rimUnit,
    spPx: sp * rimUnit,
    sgPx: Math.max(1e-4, sg * rimUnit),
    rgb: rgbOf(color),
    a: opacity,
  }))
  const k2 = 1 + BREATH_GAIN
  for (let j = 0; j < h; j++) {
    const y = j + 0.5
    const v = (y / h) * HN
    for (let i = 0; i < w; i++) {
      const x = i + 0.5
      const u = x / w
      let r1 = fill[0], g1 = fill[1], b1 = fill[2]
      for (const o of shades) {
        const du = u - o.cx, dv = v - o.cy
        const sx = (o.c * du + o.s * dv) * o.isx
        const sy = (-o.s * du + o.c * dv) * o.isy
        const m = o.a * Math.exp(-0.5 * (sx * sx + sy * sy))
        r1 += m * (o.rgb[0] - r1); g1 += m * (o.rgb[1] - g1); b1 += m * (o.rgb[2] - b1)
      }
      let r2 = r1, g2 = g1, b2 = b1
      for (const o of rims) {
        const ys = y + o.offPx
        const dx = Math.min(x, w - x), dy = Math.min(ys, h - ys)
        const dist = -sdfRect(x, ys, w, h, r)
        const ratio = Math.min(1, phi((dist - o.spPx) / o.sgPx) / Math.max(1e-9, phi((Math.min(dx, dy) - o.spPx) / o.sgPx)))
        const k = 1 - phi((dx - o.spPx) / o.sgPx) * phi((dy - o.spPx) / o.sgPx) * ratio
        const m = o.a * k
        r1 += m * (o.rgb[0] - r1); g1 += m * (o.rgb[1] - g1); b1 += m * (o.rgb[2] - b1)
        const m2 = Math.min(1, m * k2)
        r2 += m2 * (o.rgb[0] - r2); g2 += m2 * (o.rgb[1] - g2); b2 += m2 * (o.rgb[2] - b2)
      }
      const n = (rand() + rand() + rand() - 1.5) * 2 * GRAIN
      const p = (j * w + i) * 4
      d1[p] = r1 + n; d1[p + 1] = g1 + n; d1[p + 2] = b1 + n; d1[p + 3] = 255
      d2[p] = r2 + n; d2[p + 1] = g2 + n; d2[p + 2] = b2 + n; d2[p + 3] = 255
    }
  }
  c1.putImageData(i1, 0, 0)
  c2.putImageData(i2, 0, 0)
  return { rest, lift }
}

/** Soft blue light that spills from behind the card onto the backdrop. */
function buildHalo(px: number) {
  const s = 0.25
  const w = Math.max(8, Math.round((CW + 2 * BX) * px * s / CW))
  const h = Math.max(8, Math.round((CH + 2 * BY) * px * s / CW))
  const c = makeCanvas(w, h)
  const ctx = c.getContext("2d")!
  const img = ctx.createImageData(w, h)
  const [hr, hg, hb] = rgbOf(HALO.color)
  for (let j = 0; j < h; j++) {
    const v = ((j + 0.5) / h * (CH + 2 * BY) - BY) / CW
    for (let i = 0; i < w; i++) {
      const u = ((i + 0.5) / w * (CW + 2 * BX) - BX) / CW
      const a = (u - HALO.cx) / HALO.sx, e = (v - HALO.cy) / HALO.sy
      const k = Math.exp(-0.5 * (a * a + e * e)) * HALO.opacity
      const p = (j * w + i) * 4
      img.data[p] = hr; img.data[p + 1] = hg; img.data[p + 2] = hb; img.data[p + 3] = Math.min(255, k * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

/** Faint grid that fades out upward and toward the sides. */
function buildGrid(wPx: number, hPx: number, lw: number, lh: number, responsive: boolean) {
  const w = Math.max(2, Math.round(wPx))
  const h = Math.max(2, Math.round(hPx))
  const c = makeCanvas(w, h)
  const ctx = c.getContext("2d")!
  const sx = w / lw
  const sy = h / lh
  ctx.scale(sx, sy)
  ctx.strokeStyle = GRID_COLOR
  ctx.lineWidth = 1

  const dx = responsive ? 34 : GRID_DX
  const dy = responsive ? 34 : GRID_DY
  const yStart = responsive ? lh * 0.34 : 250
  const yRef = responsive ? lh * 0.68 : GRID_Y0
  const cols = Math.ceil(lw / (2 * dx)) + 1
  const rows = Math.ceil(lh / dy) + 1

  ctx.beginPath()
  for (let k = -cols; k <= cols; k++) {
    const x = lw / 2 + dx * k
    if (x < 0 || x > lw) continue
    ctx.moveTo(x, yStart); ctx.lineTo(x, lh)
  }
  for (let k = -rows; k <= rows; k++) {
    const y = yRef + dy * k
    if (y < yStart || y > lh) continue
    ctx.moveTo(0, y); ctx.lineTo(lw, y)
  }
  ctx.stroke()

  const mw = 64, mh = Math.max(16, Math.round(64 * (lh / lw)))
  const m = makeCanvas(mw, mh)
  const mc = m.getContext("2d")!
  const img = mc.createImageData(mw, mh)
  const spreadX = responsive ? lw * 0.25 : 92
  const fadeY0 = responsive ? lh * 0.44 : 350
  const fadeYSpan = responsive ? Math.max(60, lh * 0.36) : 230
  for (let j = 0; j < mh; j++) {
    const y = (j + 0.5) / mh * lh
    const my = smooth((y - fadeY0) / fadeYSpan)
    for (let i = 0; i < mw; i++) {
      const x = (i + 0.5) / mw * lw
      const mx = Math.exp(-0.5 * Math.pow((x - lw / 2) / spreadX, 2))
      img.data[(j * mw + i) * 4 + 3] = Math.round(255 * GRID_ALPHA * mx * my)
    }
  }
  mc.putImageData(img, 0, 0)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = "destination-in"
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(m, 0, 0, w, h)
  return c
}

/** Grain tile for the backdrop, as a data URL (generated, no asset). */
function grainTile() {
  const base = rgbOf(BACKDROP)
  const n = 160
  const c = makeCanvas(n, n)
  const ctx = c.getContext("2d")!
  const img = ctx.createImageData(n, n)
  const rand = rng(7)
  for (let p = 0; p < n * n * 4; p += 4) {
    const k = (rand() + rand() + rand() - 1.5) * 2 * GRAIN
    img.data[p] = base[0] + k; img.data[p + 1] = base[1] + k; img.data[p + 2] = base[2] + k; img.data[p + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL()
}

/* ---------- curve ---------- */

type Curve = { ys: Float32Array; peakX: number; lo: number; hi: number; n: number; maxX: number }

/** Monotone cubic (Steffen) through evenly spaced points, sampled once per logical unit. */
function buildCurve(data: number[], lw: number, plotX0: number, plotX1: number, plotTop: number, plotBottom: number): Curve {
  const maxX = Math.max(2, Math.ceil(lw))
  const vals = data.length >= 2 ? data : data.length === 1 ? [data[0], data[0]] : [0, 0]
  const n = vals.length
  let lo = Infinity, hi = -Infinity, pk = 0
  for (let i = 0; i < n; i++) {
    if (vals[i] < lo) lo = vals[i]
    if (vals[i] > hi) { hi = vals[i]; pk = i }
  }
  const span = hi - lo || 1
  const yv = vals.map((v) => (hi === lo ? (plotTop + plotBottom) / 2 : plotTop + (1 - (v - lo) / span) * (plotBottom - plotTop)))
  const h = (plotX1 - plotX0) / (n - 1)
  const sl: number[] = []
  for (let i = 0; i < n - 1; i++) sl.push((yv[i + 1] - yv[i]) / h)
  const m: number[] = [sl[0]]
  for (let i = 1; i < n - 1; i++) {
    const a = sl[i - 1], b = sl[i]
    m.push((Math.sign(a) + Math.sign(b)) * Math.min(Math.abs(a), Math.abs(b), 0.25 * Math.abs(a + b)))
  }
  m.push(sl[n - 2])
  const ys = new Float32Array(maxX + 1)
  for (let x = 0; x <= maxX; x++) {
    let y: number
    if (x <= plotX0) y = yv[0] + (x - plotX0) * m[0]
    else if (x >= plotX1) y = yv[n - 1] + (x - plotX1) * m[n - 1]
    else {
      const t = (x - plotX0) / h
      const i = Math.min(n - 2, Math.floor(t))
      const f = t - i
      const f2 = f * f, f3 = f2 * f
      y = (2 * f3 - 3 * f2 + 1) * yv[i] + (f3 - 2 * f2 + f) * h * m[i] + (-2 * f3 + 3 * f2) * yv[i + 1] + (f3 - f2) * h * m[i + 1]
    }
    ys[x] = y
  }
  return { ys, peakX: plotX0 + pk * h, lo, hi, n, maxX }
}

function curveY(ys: Float32Array, x: number, maxX: number) {
  const xc = Math.max(0, Math.min(maxX, x))
  const i = Math.min(maxX - 1, Math.floor(xc))
  const f = xc - i
  return ys[i] * (1 - f) + ys[i + 1] * f
}

const lineAlpha = (d: number, falloff: number, floor: number) =>
  floor + (1 - floor) * Math.exp(-Math.pow(Math.abs(d) / falloff, LINE_POWER))

/* ---------- timeline ---------- */

type Frame = { grid: number; draw: number; erase: number; dotS: number; dotA: number; num: number; numA: number; numY: number; arrow: number; arrowA: number; breath: number }

function inverseEase(target: number) {
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2
    if (easeInOut(m) < target) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}

function frameAt(t: number, loop: number): Frame {
  const f: Frame = {
    grid: smooth(t / T_GRID),
    draw: easeInOut((t - T_DRAW0) / T_DRAW),
    erase: 0,
    dotS: backOut((t - T_DRAW0) / 0.4),
    dotA: smooth((t - T_DRAW0) / 0.2),
    num: easeOut((t - T_NUM0) / T_NUM),
    numA: smooth((t - T_NUM0) / 0.45),
    numY: 1 - easeOut((t - T_NUM0) / 0.7),
    arrow: backOut((t - T_ARROW) / 0.45),
    arrowA: smooth((t - T_ARROW) / 0.18),
    breath: 0,
  }
  if (loop > 0) {
    const L = loop
    const out = (a: number, d: number) => 1 - smooth((t - (L - a)) / d)
    f.erase = easeInOut((t - (L - 1.4)) / 1.15)
    const dk = out(1.05, 0.45)
    f.dotA *= dk
    f.dotS *= 0.6 + 0.4 * dk
    const nk = out(1.3, 0.55)
    f.numA *= nk
    f.arrowA *= nk
    f.numY -= (1 - nk) * 0.7
    f.grid *= out(1.1, 0.85)
    const s = (((t - (L - 2.2)) % L) + L) % L
    f.breath = s < T_BREATH ? Math.pow(Math.sin((Math.PI * s) / T_BREATH), 2) : 0
  } else if (t > T_REST) {
    f.breath = 0.6 * Math.pow(Math.sin((Math.PI * (t - T_REST)) / 7), 2)
  }
  return f
}

/* ---------- component ---------- */

export function PeakChart({
  data,
  labels,
  value = 400,
  valueSuffix = "%",
  decimals = 0,
  title = "Conversion rate",
  caption = "Increase vs last month",
  updatedText = "Data updated 2h ago",
  trend = "up",
  periods = ["Weekly", "Monthly", "Yearly"],
  period,
  defaultPeriod = "Monthly",
  onPeriodChange,
  accent = BASE_ACCENT,
  width = 420,
  height,
  borderRadius,
  halo: haloProp,
  loop = 0,
  backdrop = false,
  formatValue,
  font = "inherit",
  className,
  style,
}: PeakChartProps) {
  const [innerPeriod, setInnerPeriod] = React.useState(defaultPeriod)
  const current = period ?? innerPeriod
  const [open, setOpen] = React.useState(false)
  const [grain, setGrain] = React.useState<string | null>(null)

  const responsive = height !== undefined
  const cardW = Math.max(180, responsive ? Math.round(width) : width)
  const cardH = responsive ? Math.max(200, Math.round(height)) : cardW * HN
  const showHalo = haloProp ?? !responsive

  const u = responsive ? 1 : cardW / CW
  const lw = responsive ? cardW : CW
  const lh = responsive ? cardH : CH
  const cardR = borderRadius !== undefined
    ? Math.min(borderRadius, cardW / 2, cardH / 2)
    : CR * (cardW / CW)
  const lr = responsive ? cardR : cardR / u
  const uiScale = responsive
    ? Math.max(0.56, Math.min(0.76, Math.min(cardW / 520, cardH / 500)))
    : u

  const padX = responsive ? Math.round(Math.max(20, Math.min(28, cardW * 0.042))) : 45.6 * u
  const topY = responsive ? Math.round(Math.max(18, Math.min(24, cardH * 0.062))) : 43.6 * u
  const captionTop = responsive ? Math.round(cardH - Math.max(32, cardH * 0.11)) : 560.9 * u
  const rawDigitsLen = value.toLocaleString("en-US", { maximumFractionDigits: decimals }).length
  const baseValFont = responsive ? Math.round(Math.max(36, Math.min(60, cardH * 0.16))) : 89.2 * u
  const valFontPx = rawDigitsLen > 7 ? (responsive ? Math.round(baseValFont * 0.72) : 58 * u) : baseValFont
  const valueTop = responsive ? captionTop - valFontPx - 10 : 469 * u
  const titleTop = responsive ? valueTop - 22 : 441.4 * u

  const plotX0 = responsive ? Math.round(Math.max(20, cardW * 0.04)) : PLOT_X0
  const plotX1 = responsive ? Math.round(cardW - Math.max(22, cardW * 0.045)) : PLOT_X1
  const plotTop = responsive ? Math.round(Math.max(topY + 34, cardH * 0.19)) : PLOT_TOP
  const plotBottom = responsive ? Math.round(Math.max(plotTop + 44, titleTop - 20)) : PLOT_BOTTOM

  const series = data ?? SERIES[current]?.data ?? MONTH_DATA
  const builtIn = SERIES[current]
  const pointLabels = labels ?? (builtIn && builtIn.data.length === series.length ? builtIn.labels : undefined)

  const rootRef = React.useRef<HTMLDivElement>(null)
  const cardRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const digitsRef = React.useRef<HTMLSpanElement>(null)
  const numRef = React.useRef<HTMLDivElement>(null)
  const arrowRef = React.useRef<SVGSVGElement>(null)
  const readRef = React.useRef<HTMLDivElement>(null)
  const readValRef = React.useRef<HTMLSpanElement>(null)
  const readLabRef = React.useRef<HTMLSpanElement>(null)
  const pillRef = React.useRef<HTMLButtonElement>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)

  const live = React.useRef({
    curve: buildCurve(series, lw, plotX0, plotX1, plotTop, plotBottom),
    from: null as Curve | null,
    morph: 1,
    labels: pointLabels,
    values: series,
    value,
    shownValue: 0,
    valueFrom: 0,
    valueT: 1,
    hover: null as number | null,
    hoverX: 0,
    hoverMix: 0,
    fmt: formatValue,
    suffix: valueSuffix,
    decimals,
    loop,
    kick: () => {},
  })
  live.current.labels = pointLabels
  live.current.values = series
  live.current.fmt = formatValue
  live.current.suffix = valueSuffix
  live.current.decimals = decimals
  live.current.loop = loop

  const key = series.join(",")
  const geomKey = `${lw}:${lh}:${plotX0}:${plotX1}:${plotTop}:${plotBottom}`
  const prevGeomRef = React.useRef(geomKey)
  const firstData = React.useRef(true)

  // Rebuild immediately on geometry resize; morph smoothly when only data changes.
  React.useEffect(() => {
    const L = live.current
    if (prevGeomRef.current !== geomKey) {
      prevGeomRef.current = geomKey
      L.curve = buildCurve(series, lw, plotX0, plotX1, plotTop, plotBottom)
      L.from = null
      L.morph = 1
      L.hover = null
      L.hoverMix = 0
      L.kick()
      return
    }
    if (firstData.current) { firstData.current = false; return }
    const next = buildCurve(series, lw, plotX0, plotX1, plotTop, plotBottom)
    const t = easeInOut(L.morph)
    if (L.from && L.morph < 1 && L.from.maxX === L.curve.maxX) {
      const ys = new Float32Array(L.curve.maxX + 1)
      for (let x = 0; x <= L.curve.maxX; x++) ys[x] = L.from.ys[x] + (L.curve.ys[x] - L.from.ys[x]) * t
      L.from = { ...L.curve, ys, peakX: L.from.peakX + (L.curve.peakX - L.from.peakX) * t }
    } else L.from = L.curve
    L.curve = next
    L.morph = 0
    L.kick()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, geomKey])

  // Headline value changes re-tween the number.
  React.useEffect(() => {
    const L = live.current
    if (L.value === value) return
    L.valueFrom = L.shownValue
    L.value = value
    L.valueT = 0
    L.kick()
  }, [value])

  React.useEffect(() => {
    if (backdrop && !grain) setGrain(grainTile())
  }, [backdrop, grain])

  // The render loop.
  React.useEffect(() => {
    const canvas = canvasRef.current
    const card = cardRef.current
    if (!canvas || !card) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const L = live.current
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1))

    const bxc = showHalo ? Math.ceil(BX * u) : 0
    const byc = showHalo ? Math.ceil(BY * u) : 0
    const bx = bxc * dpr
    const by = byc * dpr
    canvas.width = Math.ceil(lw * u * dpr + 2 * bx)
    canvas.height = Math.ceil(lh * u * dpr + 2 * by)
    canvas.style.left = `${-bxc}px`
    canvas.style.top = `${-byc}px`
    canvas.style.width = `${canvas.width / dpr}px`
    canvas.style.height = `${canvas.height / dpr}px`

    const maxFieldDim = 640
    const fieldScale = Math.min(dpr, maxFieldDim / Math.max(cardW, cardH))
    const { rest: field, lift: bright } = buildField(
      Math.max(64, cardW * fieldScale),
      Math.max(64, cardH * fieldScale),
      cardR * fieldScale,
      11
    )
    const grid = buildGrid(cardW * dpr, cardH * dpr, lw, lh, responsive)
    const haloCanvas = showHalo ? buildHalo(cardW) : null

    const lineW = responsive ? LINE_W * uiScale : LINE_W
    const lineFalloff = responsive ? Math.max(130, lw * 0.36) : LINE_FALLOFF
    const lineFloor = responsive ? 0.24 : 0
    const lineCenter = responsive ? LINE_CENTER * uiScale : LINE_CENTER
    const dotR = responsive ? DOT_R * uiScale : DOT_R
    const dotDx = responsive ? DOT_DX * uiScale : DOT_DX
    const dotDy = responsive ? DOT_DY * uiScale : DOT_DY
    const dotHaloR = responsive ? 30 * uiScale : 30
    const pulseTravel = responsive ? 26 * uiScale : 26

    const tLand = (frac: number) => T_DRAW0 + T_DRAW * inverseEase(frac)

    let clock = reduce ? T_REST + 0.01 : 0
    let started = reduce
    let visible = true
    let raf = 0
    let last = performance.now()

    const roundRect = () => {
      ctx.beginPath()
      ctx.moveTo(lr, 0)
      ctx.arcTo(lw, 0, lw, lh, lr)
      ctx.arcTo(lw, lh, 0, lh, lr)
      ctx.arcTo(0, lh, 0, 0, lr)
      ctx.arcTo(0, 0, lw, 0, lr)
      ctx.closePath()
    }

    const draw = (dt: number) => {
      const loopS = L.loop > 0 ? Math.max(6, L.loop) : 0
      const hovering = L.hover !== null
      if (started && !reduce) {
        const tl = loopS ? clock % loopS : clock
        const frozen = hovering && tl >= T_REST && (!loopS || tl < loopS - 2.2)
        if (!frozen) clock += dt
      }
      const t = loopS ? clock % loopS : clock
      const F = started ? frameAt(t, loopS) : frameAt(0, 0)
      if (reduce) { F.breath = 0 }

      // morph
      if (L.morph < 1) L.morph = reduce ? 1 : Math.min(1, L.morph + dt / T_MORPH)
      const mk = easeInOut(L.morph)
      const C = L.curve
      const canMorph = L.from && L.morph < 1 && L.from.maxX === C.maxX
      const ys = canMorph ? new Float32Array(C.maxX + 1) : C.ys
      if (ys !== C.ys && L.from) {
        for (let x = 0; x <= C.maxX; x++) ys[x] = L.from.ys[x] + (C.ys[x] - L.from.ys[x]) * mk
      }
      const peakX = canMorph && L.from ? L.from.peakX + (C.peakX - L.from.peakX) * mk : C.peakX

      // hover easing
      const landed = t >= tLand((peakX + dotDx) / lw) && F.erase <= 0 && F.dotA > 0.99
      const wantHover = hovering && (landed || reduce)
      if (L.hover !== null) L.hoverX = reduce ? L.hover : L.hoverX + (L.hover - L.hoverX) * (1 - Math.exp(-dt * 14))
      L.hoverMix = reduce ? (wantHover ? 1 : 0) : L.hoverMix + ((wantHover ? 1 : 0) - L.hoverMix) * (1 - Math.exp(-dt * 10))

      // number
      if (L.valueT < 1) L.valueT = reduce ? 1 : Math.min(1, L.valueT + dt / 0.9)
      const target = L.valueFrom + (L.value - L.valueFrom) * easeOut(L.valueT)
      const shown = target * F.num
      L.shownValue = shown
      if (digitsRef.current) {
        const txt = shown.toLocaleString("en-US", { minimumFractionDigits: L.decimals, maximumFractionDigits: L.decimals })
        if (digitsRef.current.textContent !== txt) digitsRef.current.textContent = txt
      }
      if (numRef.current) {
        numRef.current.style.opacity = String(F.numA)
        numRef.current.style.transform = `translateY(${(F.numY * 5 * uiScale).toFixed(2)}px)`
        const blur = Math.abs(F.numY) * 6 * uiScale
        numRef.current.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : ""
      }
      if (arrowRef.current) {
        arrowRef.current.style.opacity = String(F.arrowA)
        arrowRef.current.style.transform = `scale(${Math.max(0, F.arrow).toFixed(3)})`
      }

      // canvas
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const s = dpr * u
      ctx.setTransform(s, 0, 0, s, bx, by)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = "high"
      if (haloCanvas) {
        ctx.drawImage(haloCanvas, -BX, -BY, lw + 2 * BX, lh + 2 * BY)
      }
      ctx.save()
      roundRect()
      ctx.clip()
      ctx.drawImage(field, 0, 0, lw, lh)
      if (F.breath > 0.001) {
        ctx.globalAlpha = F.breath
        ctx.drawImage(bright, 0, 0, lw, lh)
      }
      if (F.grid > 0.001) {
        ctx.globalAlpha = F.grid
        ctx.drawImage(grid, 0, 0, lw, lh)
      }
      ctx.globalAlpha = 1

      // line
      const x0 = F.erase * lw
      const x1 = F.draw * lw
      if (x1 - x0 > 0.5) {
        const g = ctx.createLinearGradient(0, 0, lw, 0)
        const head = 0.95 * (1 - smooth((F.draw - 0.8) / 0.2))
        for (let i = 0; i <= 54; i++) {
          const x = (i / 54) * lw
          const edgeFade = responsive ? smooth(x / 18) * smooth((lw - x) / 18) : 1
          let a = edgeFade * lineAlpha(x - peakX - lineCenter, lineFalloff, lineFloor)
          if (head > 0.001 && x <= x1 + 10) a = Math.max(a, head * Math.exp(-Math.max(0, x1 - x) / 70))
          if (F.erase > 0) a *= smooth((x - x0) / 60)
          g.addColorStop(i / 54, rgba(LINE_COLOR, a))
        }
        ctx.strokeStyle = g
        ctx.lineWidth = lineW
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        ctx.beginPath()
        const a = Math.floor(x0)
        ctx.moveTo(x0, curveY(ys, x0, C.maxX))
        for (let x = a + 1; x < x1 && x <= C.maxX; x++) ctx.lineTo(x, ys[x])
        ctx.lineTo(x1, curveY(ys, x1, C.maxX))
        ctx.stroke()
      }

      // dot: rides the drawing tip, rests on the peak, follows the pointer on hover
      if (F.dotA > 0.001) {
        const restX = peakX + dotDx
        const baseX = Math.min(x1, restX)
        const dx = baseX + (L.hoverX - baseX) * L.hoverMix
        const dy = curveY(ys, dx, C.maxX) + dotDy * (1 - L.hoverMix) * clamp01(baseX / Math.max(1, restX))
        const sinceLand = t - tLand(restX / lw)
        const pulse = sinceLand > 0 && sinceLand < 1.1 && !reduce ? sinceLand / 1.1 : -1
        ctx.globalAlpha = F.dotA
        ctx.translate(dx, dy)
        ctx.scale(F.dotS, F.dotS)
        const boost = pulse >= 0 ? Math.sin(Math.PI * Math.min(1, pulse * 1.6)) : 0
        // halo
        const hg = ctx.createRadialGradient(0, 0, 0, 0, 0, dotHaloR)
        const ha = (a: number) => rgba(DOT_GLOW, Math.min(1, a * (1 + 0.9 * boost)))
        hg.addColorStop(0, ha(0.47)); hg.addColorStop(15 / 30, ha(0.47)); hg.addColorStop(17 / 30, ha(0.41))
        hg.addColorStop(19 / 30, ha(0.31)); hg.addColorStop(21 / 30, ha(0.17)); hg.addColorStop(23 / 30, ha(0.1))
        hg.addColorStop(25 / 30, ha(0.06)); hg.addColorStop(27 / 30, ha(0.03)); hg.addColorStop(1, ha(0))
        ctx.fillStyle = hg
        ctx.beginPath(); ctx.arc(0, 0, dotHaloR, 0, Math.PI * 2); ctx.fill()
        if (pulse >= 0) {
          const r = dotR + pulseTravel * easeOut(pulse)
          ctx.strokeStyle = rgba(PULSE_COLOR, 0.55 * (1 - pulse) * (1 - pulse))
          ctx.lineWidth = (2.2 * (1 - pulse) + 0.6) * (responsive ? uiScale : 1)
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke()
        }
        // body
        const bg = ctx.createLinearGradient(0, -dotR, 0, dotR)
        bg.addColorStop(0, DOT_TOP)
        bg.addColorStop(0.45, DOT_MID)
        bg.addColorStop(1, DOT_BOTTOM)
        ctx.fillStyle = bg
        ctx.beginPath(); ctx.arc(0, 0, dotR, 0, Math.PI * 2); ctx.fill()
        ctx.setTransform(s, 0, 0, s, bx, by)
        ctx.globalAlpha = 1

        // readout
        const rd = readRef.current
        if (rd) {
          rd.style.opacity = L.hoverMix.toFixed(3)
          const rx = Math.max(rd.offsetWidth / 2 + 8, Math.min(cardW - rd.offsetWidth / 2 - 8, dx * u))
          const ry = Math.max(rd.offsetHeight + 8, (dy - (responsive ? 18 : 26)) * u)
          rd.style.transform = `translate(${rx.toFixed(1)}px, ${ry.toFixed(1)}px) translate(-50%, -100%) scale(${(0.92 + 0.08 * L.hoverMix).toFixed(3)})`
          if (L.hoverMix > 0.01) {
            const n = L.values.length
            const idx = n <= 1 ? 0 : Math.round(((Math.max(plotX0, Math.min(plotX1, L.hover ?? dx)) - plotX0) / (plotX1 - plotX0)) * (n - 1))
            const v = L.values[idx] ?? 0
            const txt = L.fmt ? L.fmt(v) : `${Math.round(v).toLocaleString("en-US")}${L.suffix}`
            if (readValRef.current && readValRef.current.textContent !== txt) readValRef.current.textContent = txt
            const lab = L.labels?.[idx] ?? ""
            if (readLabRef.current && readLabRef.current.textContent !== lab) readLabRef.current.textContent = lab
            if (readLabRef.current) readLabRef.current.style.display = lab ? "" : "none"
          }
        }
      }
      ctx.restore()
    }

    const busy = () => {
      if (!started) return false
      if (reduce) return L.morph < 1 || Math.abs(L.hoverMix - (L.hover !== null ? 1 : 0)) > 0.001
      return true
    }
    const tick = () => {
      raf = 0
      const now = performance.now()
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      draw(dt)
      if (visible && !document.hidden && busy()) raf = requestAnimationFrame(tick)
    }
    const kick = () => {
      if (!raf && visible && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    }
    L.kick = kick
    draw(0)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      if (visible) { started = true; kick() }
      else if (raf) { cancelAnimationFrame(raf); raf = 0 }
    })
    io.observe(card)
    const onVis = () => { if (!document.hidden) kick() }
    document.addEventListener("visibilitychange", onVis)
    return () => {
      io.disconnect()
      document.removeEventListener("visibilitychange", onVis)
      if (raf) cancelAnimationFrame(raf)
      L.kick = () => {}
    }
  }, [cardW, cardH, cardR, lw, lh, lr, u, uiScale, responsive, showHalo, plotX0, plotX1])

  // close the dropdown on outside press and Escape
  React.useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || pillRef.current?.contains(t)) return
      setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); pillRef.current?.focus() }
    }
    window.addEventListener("pointerdown", down)
    window.addEventListener("keydown", key)
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key) }
  }, [open])

  const choose = (p: string) => {
    setOpen(false)
    if (p === current) return
    if (period === undefined) setInnerPeriod(p)
    onPeriodChange?.(p)
  }

  const onMove = (e: React.PointerEvent) => {
    const r = cardRef.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * lw
    const L = live.current
    const n = L.values.length
    const index = n <= 1 ? 0 : Math.round((Math.max(plotX0, Math.min(plotX1, x)) - plotX0) / (plotX1 - plotX0) * (n - 1))
    const nx = n <= 1 ? (plotX0 + plotX1) / 2 : plotX0 + index * (plotX1 - plotX0) / (n - 1)
    if (L.hover === null && L.hoverMix < 0.02) L.hoverX = nx
    L.hover = nx
    L.kick()
  }
  const onLeave = () => {
    live.current.hover = null
    live.current.kick()
  }

  const tint = (() => {
    const a = hslOf(accent), b = hslOf(BASE_ACCENT)
    if (!a || !b) return undefined
    let d = a[0] - b[0]
    if (d > 180) d -= 360
    if (d < -180) d += 360
    const k = b[1] > 0 ? a[1] / b[1] : 1
    if (Math.abs(d) < 0.5 && Math.abs(k - 1) < 0.02) return undefined
    return `hue-rotate(${d.toFixed(1)}deg) saturate(${k.toFixed(3)})`
  })()

  const px = (n: number) => `${(n * u).toFixed(3)}px`
  const spx = (n: number) => `${(n * uiScale).toFixed(2)}px`
  const textBase: React.CSSProperties = { position: "absolute", whiteSpace: "nowrap", fontFamily: font, fontStretch: "110%", fontWeight: 300, margin: 0, lineHeight: 1 }
  const trendColor = trend === "down" ? "#f08a8a" : "#93cfa2"
  const finalDigits = value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

  const hoverTop = responsive ? Math.max(0, plotTop - 28) : 96 * u
  const hoverHeight = responsive ? Math.min(cardH - hoverTop, plotBottom - plotTop + 56) : 330 * u

  const cardEl = (
    <div
      ref={cardRef}
      data-peak-chart=""
      style={{
        position: "relative",
        width: cardW,
        height: cardH,
        borderRadius: `${cardR.toFixed(2)}px`,
        overflow: showHalo ? undefined : "hidden",
        boxShadow: showHalo ? undefined : "inset 0 0 0 1px rgba(255,255,255,0.09), 0 14px 34px -14px rgba(0,0,0,0.42)",
        flex: "none",
        fontFamily: font,
        color: "#fff",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", filter: tint }}
      />
      {/* chart hover surface */}
      <div
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={onLeave}
        onPointerCancel={onLeave}
        style={{ position: "absolute", left: 0, top: `${hoverTop.toFixed(1)}px`, width: "100%", height: `${hoverHeight.toFixed(1)}px`, touchAction: "pan-y", cursor: "crosshair" }}
      />
      <p
        data-part="updated"
        style={{
          ...textBase,
          left: `${padX.toFixed(2)}px`,
          top: `${topY.toFixed(2)}px`,
          fontSize: responsive ? "12.5px" : `max(12px, ${px(18.6)})`,
          fontStretch: "107.7%",
          fontWeight: responsive ? 400 : 200,
          color: "#a5b1c4",
        }}
      >
        {updatedText}
      </p>

      {periods.length > 0 && <><button
        ref={pillRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          position: "absolute", right: `${padX.toFixed(2)}px`, top: responsive ? `${Math.max(14, topY - 5).toFixed(1)}px` : px(35), height: spx(37), borderRadius: spx(18.5), border: 0, padding: `0 ${spx(19.8)} 0 ${spx(19.4)}`,
          display: "flex", alignItems: "flex-start", gap: spx(6.72), background: "rgba(255,255,255,0.13)", cursor: "pointer", color: "#b9cdf2", fontFamily: font, outlineOffset: 2,
        }}
      >
        <span data-part="period" style={{ ...textBase, position: "relative", display: "block", marginTop: spx(10.6), fontSize: spx(17.2), fontStretch: "115%", fontWeight: 200, color: "#acc1e7" }}>{current}</span>
        <svg viewBox="0 0 12 7" aria-hidden style={{ flex: "none", marginTop: spx(15.9), width: spx(12), height: spx(7), overflow: "visible", transition: "transform .2s ease", transform: open ? "rotate(180deg)" : "none" }}>
          <path d="M0.8 0.8 L6 6 L11.2 0.8" fill="none" stroke="#9fb7e0" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </button>

      <div
        ref={menuRef}
        role="listbox"
        aria-label="Period"
        style={{
          position: "absolute", right: `${padX.toFixed(2)}px`, top: responsive ? `${(topY + 34).toFixed(1)}px` : px(80), minWidth: spx(150), padding: spx(6), borderRadius: spx(16), zIndex: 3,
          background: "rgba(20,34,64,0.55)", border: "1px solid rgba(255,255,255,0.12)",
          boxShadow: "0 18px 40px -12px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.08)",
          backdropFilter: "blur(18px) saturate(150%)", WebkitBackdropFilter: "blur(18px) saturate(150%)",
          transformOrigin: "top right", transition: "opacity .18s ease, transform .22s cubic-bezier(.2,.9,.3,1.2), visibility .22s",
          opacity: open ? 1 : 0, transform: open ? "none" : `translateY(${spx(-6)}) scale(0.96)`, visibility: open ? "visible" : "hidden",
        }}
      >
        {periods.map((p) => (
          <button
            key={p}
            type="button"
            role="option"
            aria-selected={p === current}
            onClick={() => choose(p)}
            style={{
              display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", height: spx(36), padding: `0 ${spx(12)}`,
              border: 0, borderRadius: spx(10), background: p === current ? "rgba(255,255,255,0.09)" : "transparent", cursor: "pointer",
              color: p === current ? "#e6eeff" : "#aebcd6", fontFamily: font, fontStretch: "116%", fontSize: spx(15.5), textAlign: "left",
            }}
            onPointerEnter={(e) => { if (p !== current) e.currentTarget.style.background = "rgba(255,255,255,0.06)" }}
            onPointerLeave={(e) => { if (p !== current) e.currentTarget.style.background = "transparent" }}
          >
            {p}
            {p === current && (
              <svg viewBox="0 0 12 9" aria-hidden style={{ width: spx(12), height: spx(9) }}>
                <path d="M1 4.6 L4.4 8 L11 1" fill="none" stroke="#9fc0ff" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
          </button>
        ))}
      </div>

      </>}

      {/* hover readout */}
      <div
        ref={readRef}
        aria-hidden
        style={{
          position: "absolute", left: 0, top: 0, opacity: 0, pointerEvents: "none", zIndex: 2, display: "flex", alignItems: "baseline", gap: spx(7),
          padding: `${spx(7)} ${spx(11)}`, borderRadius: spx(11), background: "rgba(18,36,72,0.72)", border: "1px solid rgba(160,195,255,0.22)",
          backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", whiteSpace: "nowrap", maxWidth: "85%", overflow: "hidden", fontFamily: font, fontStretch: "116%",
        }}
      >
        <span ref={readValRef} style={{ fontSize: `max(12px, ${spx(16)})`, fontWeight: 600, color: "#fff" }} />
        <span ref={readLabRef} style={{ overflow: "hidden", textOverflow: "ellipsis", fontSize: `max(11px, ${spx(12.5)})`, color: "#b6c5de" }} />
      </div>

      <p
        data-part="title"
        style={{
          ...textBase,
          left: 0,
          right: 0,
          textAlign: "center",
          top: `${titleTop.toFixed(2)}px`,
          fontSize: responsive ? "13.5px" : `max(12px, ${px(20.2)})`,
          fontStretch: "115%",
          fontWeight: responsive ? 400 : 200,
          color: "#9aa2b2",
        }}
      >
        {title}
      </p>
      <div ref={numRef} style={{ position: "absolute", left: 0, right: 0, top: `${valueTop.toFixed(2)}px`, display: "flex", justifyContent: "center", opacity: 0 }}>
        <div
          data-part="value"
          style={{
            position: "relative",
            fontFamily: font,
            fontWeight: 600,
            fontSize: `${valFontPx.toFixed(2)}px`,
            lineHeight: 1,
            letterSpacing: "-0.02em",
            whiteSpace: "nowrap",
            marginLeft: valueSuffix ? spx(-8.5) : 0,
          }}
        >
          <span style={{ position: "relative", display: "inline-block", fontVariantNumeric: "tabular-nums", fontStretch: "106%" }}>
            <span style={{ visibility: "hidden" }}>{finalDigits}</span>
            <span ref={digitsRef} style={{ position: "absolute", right: 0, top: 0 }}>{finalDigits}</span>
          </span>
          {valueSuffix ? (
            <span data-part="suffix" style={{ display: "inline-block", fontStretch: "76%", marginLeft: spx(1.5), marginRight: spx(-4), transform: "scaleX(0.93)", transformOrigin: "0 50%" }}>{valueSuffix}</span>
          ) : null}
          {trend !== "none" && (
            <svg
              ref={arrowRef}
              viewBox="0 0 8 8"
              aria-hidden
              style={{ position: "absolute", left: "100%", marginLeft: spx(5.5), top: spx(16.4), width: spx(7), height: spx(7), overflow: "visible", transformOrigin: "0% 100%", opacity: 0, rotate: trend === "down" ? "90deg" : undefined }}
            >
              <path d="M0.6 7.4 L7.2 0.8 M2 0.6 L7.4 0.6 L7.4 6" fill="none" stroke={trendColor} strokeWidth={1.1} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </div>
      </div>
      <p
        data-part="caption"
        style={{
          ...textBase,
          left: 0,
          right: 0,
          textAlign: "center",
          top: `${captionTop.toFixed(2)}px`,
          fontSize: responsive ? "12px" : `max(11px, ${px(11.6)})`,
          fontStretch: "108%",
          fontWeight: responsive ? 400 : 250,
          color: "#96a0b2",
        }}
      >
        {caption}
      </p>
    </div>
  )

  if (!backdrop)
    return (
      <div ref={rootRef} className={className} style={{ display: responsive ? "block" : "inline-block", ...style }}>
        {cardEl}
      </div>
    )
  return (
    <div
      ref={rootRef}
      className={className}
      style={{
        position: "relative", width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
        backgroundColor: BACKDROP, backgroundImage: grain ? `url(${grain})` : undefined, backgroundSize: "160px 160px",
        ...style,
      }}
    >
      {cardEl}
    </div>
  )
}

export default PeakChart
