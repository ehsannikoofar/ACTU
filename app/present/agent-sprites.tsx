// Original pixel-art characters for the three ACTU agents (presenter hub). Drawn as SVG "pixels" on a
// 32 × 32 grid and animated with CSS (styles in globals.css, all paused for prefers-reduced-motion).
// A shared family look: rounded body, two feet, blinking eyes and a heart antenna (Heart Institute).

type Kind = "outreach" | "maya" | "assistant";

const INK = "#17202A";
const HEART = "#C3002B";

function Body({ color, children }: { color: string; children?: React.ReactNode }) {
  return (
    <g className="spr-bob">
      {/* heart antenna */}
      <g className="spr-heart">
        <rect x="14" y="4" width="2" height="1" fill={HEART} />
        <rect x="17" y="4" width="2" height="1" fill={HEART} />
        <rect x="14" y="5" width="5" height="1" fill={HEART} />
        <rect x="15" y="6" width="3" height="1" fill={HEART} />
        <rect x="16" y="7" width="1" height="1" fill={HEART} />
      </g>
      <rect x="16" y="8" width="1" height="3" fill={INK} />
      {/* rounded body */}
      <rect x="10" y="11" width="12" height="1" fill={color} />
      <rect x="9" y="12" width="14" height="9" fill={color} />
      <rect x="10" y="21" width="12" height="1" fill={color} />
      {/* feet */}
      <rect x="11" y="22" width="3" height="2" fill={color} />
      <rect x="18" y="22" width="3" height="2" fill={color} />
      {/* eyes */}
      <g className="spr-blink">
        <rect x="12" y="15" width="2" height="2" fill={INK} />
        <rect x="18" y="15" width="2" height="2" fill={INK} />
      </g>
      {children}
    </g>
  );
}

function Outreach() {
  const c = "#1F8A73";
  return (
    <>
      <Body color={c}>
        {/* arm and phone */}
        <rect x="23" y="16" width="2" height="2" fill={c} />
        <rect x="25" y="12" width="3" height="7" fill={INK} />
        <rect className="spr-screen" x="26" y="13" width="1" height="4" fill="#9FE3D2" />
      </Body>
      {/* envelopes flying out */}
      {[0, 1, 2].map((i) => (
        <g key={i} className={`spr-env spr-env-${i}`}>
          <rect x="25" y="8" width="4" height="3" fill="#FFFFFF" stroke={INK} strokeWidth="0.25" />
          <rect x="26" y="9" width="2" height="1" fill={HEART} />
        </g>
      ))}
    </>
  );
}

function Maya() {
  const c = "#D94C6A";
  return (
    <>
      <Body color={c}>
        {/* headset */}
        <rect x="9" y="11" width="14" height="1" fill={INK} />
        <rect x="8" y="13" width="1" height="4" fill={INK} />
        <rect x="23" y="13" width="1" height="4" fill={INK} />
        <rect x="22" y="17" width="1" height="1" fill={INK} />
        <rect x="20" y="18" width="2" height="1" fill={INK} />
        {/* smile */}
        <rect x="13" y="18" width="1" height="1" fill={INK} />
        <rect x="14" y="19" width="4" height="1" fill={INK} />
        <rect x="18" y="18" width="1" height="1" fill={INK} />
      </Body>
      {/* speech bubble with typing dots */}
      <g className="spr-bubble">
        <rect x="22" y="2" width="9" height="6" fill="#FFFFFF" stroke={INK} strokeWidth="0.3" />
        <rect x="23" y="8" width="2" height="1" fill="#FFFFFF" />
        <rect className="spr-dot spr-dot-0" x="24" y="4" width="1" height="2" fill={INK} />
        <rect className="spr-dot spr-dot-1" x="26" y="4" width="1" height="2" fill={INK} />
        <rect className="spr-dot spr-dot-2" x="28" y="4" width="1" height="2" fill={INK} />
      </g>
    </>
  );
}

function Assistant() {
  const c = "#2E4C7E";
  return (
    <Body color={c}>
      {/* round glasses: two lens frames and a bridge */}
      {[11, 17].map((x) => (
        <g key={x} fill={INK}>
          <rect x={x} y="14" width="4" height="0.6" />
          <rect x={x} y="17.4" width="4" height="0.6" />
          <rect x={x} y="14" width="0.6" height="4" />
          <rect x={x + 3.4} y="14" width="0.6" height="4" />
        </g>
      ))}
      <rect x="15" y="15" width="2" height="0.6" fill={INK} />
      {/* small smile */}
      <rect x="14" y="19" width="4" height="1" fill={INK} />
      {/* clipboard with items being checked */}
      <rect x="3" y="12" width="7" height="10" fill="#F4E7C8" stroke={INK} strokeWidth="0.3" />
      <rect x="5" y="11" width="3" height="2" fill={INK} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect x="6" y={15 + i * 2} width="3" height="1" fill="#9AA3AE" />
          <rect className={`spr-check spr-check-${i}`} x="4" y={15 + i * 2} width="1" height="1" fill="#0E6B5C" />
        </g>
      ))}
      <rect x="9" y="17" width="1" height="2" fill={c} />
    </Body>
  );
}

export function AgentSprite({ kind, size = 168, label }: { kind: Kind; size?: number; label: string }) {
  return (
    <svg className={`sprite sprite-${kind}`} width={size} height={Math.round((size * 25) / 32)} viewBox="0 1 32 25" shapeRendering="crispEdges" role="img" aria-label={label}>
      {kind === "outreach" ? <Outreach /> : kind === "maya" ? <Maya /> : <Assistant />}
    </svg>
  );
}
