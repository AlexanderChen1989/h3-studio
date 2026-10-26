/** The mobile design's icons (EmployeeMobileApp IC), on a 24-unit grid: "r:" a rect, "c:" a circle, else a path. */
const IC: Record<string, string[]> = {
  film: ["r:3,3,18,18", "M7 3v18", "M17 3v18", "M3 7.5h4", "M3 12h18", "M3 16.5h4", "M17 7.5h4", "M17 16.5h4"],
  pkg: ["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.3 7 12 12l8.7-5", "M12 22V12"],
  image: ["r:3,3,18,18", "c:9,9,2", "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"],
  video: ["m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 10.5", "r:2,6,14,12"],
  audio: ["M9 18V5l12-2v13", "c:6,18,3", "c:18,16,3"],
  mic: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"],
  upload: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m17 8-5-5-5 5", "M12 3v12"],
  download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"],
  plus: ["M5 12h14", "M12 5v14"], x: ["M18 6 6 18", "m6 6 12 12"], play: ["M7 4l13 8-13 8V4z"], pause: ["M8 5v14", "M16 5v14"],
  check: ["M20 6 9 17l-5-5"], back: ["m15 18-6-6 6-6"], fwd: ["m9 18 6-6-6-6"], stop: ["r:6,6,12,12"],
  moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"], trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  text: ["M4 7V4h16v3", "M9 20h6", "M12 4v16"], frames: ["r:2,6,8,12", "r:14,6,8,12", "M10 12h4"], ref: ["r:3,3,7,7", "r:14,3,7,7", "r:3,14,7,7", "r:14,14,7,7"],
  loader: ["M21 12a9 9 0 1 1-6.2-8.6"], info: ["c:12,12,10", "M12 16v-4", "M12 8h.01"], up: ["m18 15-6-6-6 6"], down: ["m6 9 6 6 6-6"], arrow: ["M5 12h14", "m12 5 7 7-7 7"],
  copy: ["r:8,8,14,14", "M4 16V4a2 2 0 0 1 2-2h10"], user: ["c:12,8,5", "M20 21a8 8 0 0 0-16 0"],
  warn: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"],
  sparkle: ["M12 3l1.9 5.8 5.8 1.9-5.8 1.9L12 18.4l-1.9-5.8-5.8-1.9 5.8-1.9z"],
  camera: ["M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z", "c:12,13,3"],
  list: ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"], more: ["c:5,12,1", "c:12,12,1", "c:19,12,1"],
  logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
  minus: ["M5 12h14"], layers: ["m12 2 10 5-10 5L2 7l10-5z", "m2 17 10 5 10-5", "m2 12 10 5 10-5"],
  sliders: ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M1 14h6", "M9 8h6", "M17 16h6"],
  swap: ["m16 3 4 4-4 4", "M20 7H4", "m8 21-4-4 4-4", "M4 17h16"], shield: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"],
};
IC.voice = IC.mic;

export function MIcon({ name, size = 16, w = 1.5 }: { name: string; size?: number; w?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", flex: "none" }} aria-hidden>
      {(IC[name] ?? []).map((d, i) => {
        if (d.startsWith("r:")) {
          const [x, y, width, height] = d.slice(2).split(",");
          return <rect key={i} x={x} y={y} width={width} height={height} rx={1} />;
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

export function Spin({ size = 18 }: { size?: number }) {
  return <span className="m-spin"><MIcon name="loader" size={size} /></span>;
}
