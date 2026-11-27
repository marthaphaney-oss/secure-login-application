// KeyArt.jsx — the line-art key on the sign-in screen. Every path has
// pathLength="1" so one CSS animation (see .key .draw) can "draw" them all.
export default function KeyArt() {
  return (
    <svg className="key" viewBox="0 0 540 150" aria-hidden="true">
      {/* the bow (ring) */}
      <path className="draw" pathLength="1" d="M 118 75 a 48 48 0 1 0 -96 0 a 48 48 0 1 0 96 0" />
      <path className="draw" pathLength="1" d="M 84 75 a 14 14 0 1 0 -28 0 a 14 14 0 1 0 28 0" />
      {/* the blade, top edge and tip */}
      <path className="draw" pathLength="1" d="M 118 59 H 505 L 530 75 L 505 91" />
      {/* the bottom edge with the bitting (the cuts that make a key unique) */}
      <path
        className="draw"
        pathLength="1"
        d="M 118 91 H 200 V 110 H 226 V 124 H 252 V 102 H 278 V 130 H 304 V 112 H 330 V 120 H 356 V 98 H 382 V 126 H 408 V 106 H 434 V 91 H 505"
      />
    </svg>
  );
}
