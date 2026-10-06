// Lucide paths from the design prototype (design/soft.dc.html IC map). "r:x,y,w,h" = rect, "c:cx,cy,r" = circle.
const IC = {
  film: ["r:3,3,18,18", "M7 3v18", "M17 3v18", "M3 7.5h4", "M3 12h18", "M3 16.5h4", "M17 7.5h4", "M17 16.5h4"],
  pkg: ["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.3 7 12 12l8.7-5", "M12 22V12"],
  image: ["r:3,3,18,18", "c:9,9,2", "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"],
  video: ["m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 10.5", "r:2,6,14,12"],
  audio: ["M9 18V5l12-2v13", "c:6,18,3", "c:18,16,3"],
  mic: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"],
  upload: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m17 8-5-5-5 5", "M12 3v12"],
  download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"],
  workflow: ["r:3,3,8,8", "r:13,13,8,8", "M7 11v4a2 2 0 0 0 2 2h4"],
  plus: ["M5 12h14", "M12 5v14"],
  x: ["M18 6 6 18", "m6 6 12 12"],
  play: ["M7 4l13 8-13 8V4z"],
  pause: ["M8 5v14", "M16 5v14"],
  check: ["M20 6 9 17l-5-5"],
  back: ["m15 18-6-6 6-6"],
  fwd: ["m9 18 6-6-6-6"],
  gear: ["c:12,12,3", "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"],
  stop: ["r:6,6,12,12"],
  slider: ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M2 14h4", "M10 8h4", "M18 16h4"],
  edit: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"],
  moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"],
  sun: ["c:12,12,4", "M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41"],
  link: ["M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"],
  trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z", "c:12,12,3"],
  text: ["M4 7V4h16v3", "M9 20h6", "M12 4v16"],
  frames: ["r:2,6,8,12", "r:14,6,8,12", "M10 12h4"],
  ref: ["r:3,3,7,7", "r:14,3,7,7", "r:3,14,7,7", "r:14,14,7,7"],
  loader: ["M21 12a9 9 0 1 1-6.2-8.6"],
  info: ["c:12,12,10", "M12 16v-4", "M12 8h.01"],
  up: ["m18 15-6-6-6 6"],
  down: ["m6 9 6 6 6-6"],
  arrow: ["M5 12h14", "m12 5 7 7-7 7"],
  sparkle: ["M12 3l1.9 5.8 5.8 1.9-5.8 1.9L12 18.4l-1.9-5.8-5.8-1.9 5.8-1.9z"],
  user: ["c:12,8,5", "M20 21a8 8 0 0 0-16 0"],
  copy: ["r:9,9,13,13", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"],
} as const;
export type IconName = keyof typeof IC;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", flex: "none" }}>
      {IC[name].map((d, i) => {
        if (d.startsWith("r:")) {
          const [x, y, w, h] = d.slice(2).split(",");
          return <rect key={i} x={x} y={y} width={w} height={h} rx={1} />;
        }
        if (d.startsWith("c:")) {
          const [cx, cy, r] = d.slice(2).split(",");
          return <circle key={i} cx={cx} cy={cy} r={r} />;
        }
        return <path key={i} d={d} />;
      })}
    </svg>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <span className="spin">
      <Icon name="loader" size={size} />
    </span>
  );
}
