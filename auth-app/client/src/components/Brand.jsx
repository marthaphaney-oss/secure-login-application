// Brand.jsx — the small keyhole mark + name.
export default function Brand() {
  return (
    <span className="brand">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {/* a keyhole: round head + tapered stem */}
        <circle cx="12" cy="9" r="5" />
        <path d="M9.5 12.5h5l1.5 8h-8z" />
      </svg>
      SecureLogin
    </span>
  );
}
