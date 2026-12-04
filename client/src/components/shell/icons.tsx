// STUB (Phase A) — owner: C1. Icon is complete: 24×24 stroke line icons, colored by currentColor.

export type IconName =
  | "menu" | "close" | "home" | "grid" | "search" | "heart" | "clock" | "history" | "calendar" | "bell"
  | "user" | "users" | "settings" | "help" | "logout" | "power" | "shield" | "shieldCheck" | "building" | "chart"
  | "clipboard" | "list" | "star" | "door" | "lock" | "key" | "bed" | "layers" | "check" | "checkCircle"
  | "alert" | "info" | "chevronDown" | "chevronRight" | "chevronLeft" | "plus" | "edit" | "trash" | "download" | "upload"
  | "globe" | "sun" | "moon" | "monitor" | "eye" | "eyeOff" | "mail" | "phone" | "mapPin" | "wifiOff"
  | "refresh" | "lifebuoy" | "sliders" | "activity" | "payments" | "inbox" | "crown" | "external" | "smartphone";

export interface IconProps {
  name: IconName;
  /** Width and height in px (default 20). */
  size?: number;
  className?: string;
  /** Accessible name; without it the icon is decorative (aria-hidden). */
  title?: string;
}

/** Circle as a path (cx, cy, r). */
function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

/** Rounded rectangle as a path. */
function rect(x: number, y: number, w: number, h: number, r = 0): string {
  if (!r) return `M${x} ${y}h${w}v${h}h${-w}z`;
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}`
    + `h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
}

/** Polyline ("x1 y1 x2 y2 …") as a path; `close` makes it a polygon. */
function poly(points: string, close = false): string {
  const n = points.trim().split(/\s+/);
  const pairs: string[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) pairs.push(`${n[i]} ${n[i + 1]}`);
  return `M${pairs.join("L")}${close ? "z" : ""}`;
}

const SHIELD = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
const TRAY = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4";

const ICONS: Record<IconName, readonly string[]> = {
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  home: ["M3 10.5L12 3l9 7.5", "M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9"],
  grid: [rect(3, 3, 7, 7, 1), rect(14, 3, 7, 7, 1), rect(14, 14, 7, 7, 1), rect(3, 14, 7, 7, 1)],
  search: [circle(11, 11, 7), "M20 20l-3.5-3.5"],
  heart: [
    "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z",
  ],
  clock: [circle(12, 12, 9), poly("12 7 12 12 15.5 14")],
  history: ["M3 12a9 9 0 1 0 2.64-6.36L3 8.27", "M3 3v5.27h5.27", "M12 7v5l3 2"],
  calendar: [rect(3, 5, 18, 16, 2), "M16 3v4", "M8 3v4", "M3 10h18"],
  bell: ["M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9", "M13.73 21a2 2 0 0 1-3.46 0"],
  user: [circle(12, 8, 4), "M4 21a8 8 0 0 1 16 0"],
  users: [circle(9, 7, 4), "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2", "M23 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  settings: [
    circle(12, 12, 3),
    circle(12, 12, 7),
    "M12 2.5V5",
    "M12 19v2.5",
    "M20.2 7.25l-2.15 1.25",
    "M3.8 7.25l2.15 1.25",
    "M3.8 16.75l2.15-1.25",
    "M20.2 16.75l-2.15-1.25",
  ],
  help: [circle(12, 12, 9), "M9.1 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3", "M12 17h.01"],
  logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", poly("16 17 21 12 16 7"), "M21 12H9"],
  power: ["M18.36 6.64a9 9 0 1 1-12.73 0", "M12 2v10"],
  shield: [SHIELD],
  shieldCheck: [SHIELD, poly("9 12 11 14 15 10")],
  building: [
    "M4 21V4a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v17",
    "M2 21h20",
    "M9 7h1",
    "M14 7h1",
    "M9 11h1",
    "M14 11h1",
    "M9 15h1",
    "M14 15h1",
    "M10 21v-3h4v3",
  ],
  chart: ["M3 3v18h18", "M8 16v-4", "M13 16V8", "M18 16v-7"],
  clipboard: ["M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2", rect(8, 2, 8, 4, 1)],
  list: ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"],
  star: [poly("12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26", true)],
  door: ["M3 21h18", "M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17", "M14 12h.01"],
  lock: [rect(4, 11, 16, 10, 2), "M8 11V7a4 4 0 0 1 8 0v4"],
  key: [circle(7.5, 15.5, 4.5), "M10.7 12.3L20 3", "M16.5 6.5l2.5 2.5", "M19 4l2 2"],
  bed: ["M3 7v13", "M3 16h18", "M21 20v-6a2 2 0 0 0-2-2h-9v4", circle(7, 12.5, 2)],
  layers: [poly("12 2 2 7 12 12 22 7", true), poly("2 17 12 22 22 17"), poly("2 12 12 17 22 12")],
  check: [poly("20 6 9 17 4 12")],
  checkCircle: [circle(12, 12, 9), poly("8 12 11 15 16 9")],
  alert: [
    "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z",
    "M12 9v4",
    "M12 17h.01",
  ],
  info: [circle(12, 12, 9), "M12 16v-4", "M12 8h.01"],
  chevronDown: [poly("6 9 12 15 18 9")],
  chevronRight: [poly("9 18 15 12 9 6")],
  chevronLeft: [poly("15 18 9 12 15 6")],
  plus: ["M12 5v14", "M5 12h14"],
  edit: ["M12 20h9", "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"],
  trash: [
    "M3 6h18",
    "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
    "M10 11v6",
    "M14 11v6",
  ],
  download: [TRAY, poly("7 10 12 15 17 10"), "M12 15V3"],
  upload: [TRAY, poly("17 8 12 3 7 8"), "M12 3v12"],
  globe: [circle(12, 12, 9), "M3 12h18", "M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"],
  sun: [
    circle(12, 12, 4),
    "M12 2v2",
    "M12 20v2",
    "M4.93 4.93l1.41 1.41",
    "M17.66 17.66l1.41 1.41",
    "M2 12h2",
    "M20 12h2",
    "M4.93 19.07l1.41-1.41",
    "M17.66 6.34l1.41-1.41",
  ],
  moon: ["M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"],
  monitor: [rect(2, 3, 20, 14, 2), "M8 21h8", "M12 17v4"],
  eye: ["M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z", circle(12, 12, 3)],
  eyeOff: [
    "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94",
    "M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19",
    "M14.12 14.12a3 3 0 1 1-4.24-4.24",
    "M1 1l22 22",
  ],
  mail: [rect(2, 4, 20, 16, 2), poly("22 6 12 13 2 6")],
  phone: [rect(6, 2, 12, 20, 2), "M11 18h2"],
  smartphone: [rect(5, 2, 14, 20, 2), "M9 18h6"],
  mapPin: ["M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z", circle(12, 10, 3)],
  wifiOff: [
    "M1 1l22 22",
    "M16.72 11.06A10.94 10.94 0 0 1 19 12.55",
    "M5 12.55a10.94 10.94 0 0 1 5.17-2.39",
    "M10.71 5.05A16 16 0 0 1 22.58 9",
    "M1.42 9a15.91 15.91 0 0 1 4.7-2.88",
    "M8.53 16.11a6 6 0 0 1 6.95 0",
    "M12 20h.01",
  ],
  refresh: [
    poly("23 4 23 10 17 10"),
    poly("1 20 1 14 7 14"),
    "M3.51 9a9 9 0 0 1 14.85-3.36L23 10",
    "M1 14l4.64 4.36A9 9 0 0 0 20.49 15",
  ],
  lifebuoy: [
    circle(12, 12, 9),
    circle(12, 12, 4),
    "M4.93 4.93l4.24 4.24",
    "M14.83 14.83l4.24 4.24",
    "M14.83 9.17l4.24-4.24",
    "M4.93 19.07l4.24-4.24",
  ],
  sliders: [
    "M4 21v-7",
    "M4 10V3",
    "M12 21v-9",
    "M12 8V3",
    "M20 21v-5",
    "M20 12V3",
    "M1 14h6",
    "M9 8h6",
    "M17 16h6",
  ],
  activity: [poly("22 12 18 12 15 21 9 3 6 12 2 12")],
  payments: [rect(2, 6, 20, 12, 2), circle(12, 12, 2.5), "M6 12h.01", "M18 12h.01"],
  inbox: [
    poly("22 12 16 12 14 15 10 15 8 12 2 12"),
    "M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
  ],
  crown: [poly("3 17 2 7 7.5 11 12 4 16.5 11 22 7 21 17", true), "M4 21h16"],
  external: ["M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", poly("15 3 21 3 21 9"), "M10 14L21 3"],
};

export function Icon({ name, size = 20, className, title }: IconProps) {
  const paths = ICONS[name] ?? ICONS.help;
  return (
    <svg
      className={className ? `sw-icon ${className}` : "sw-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export default Icon;
