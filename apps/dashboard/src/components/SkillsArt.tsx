/** Decorative drawings for the skills analytics page. */
export function EmptySearchArt() {
  return (
    <svg viewBox="0 0 240 120" width="240" height="120" aria-hidden="true">
      <g fill="#dbeafe">
        <path d="M62 108C20 92 16 58 24 40c22 6 46 30 46 68Z" />
        <path d="M178 108c42-16 44-42 38-58-22 4-42 26-38 58Z" />
        <path d="M70 108C42 70 50 36 62 24c16 16 26 50 8 84Z" opacity=".6" />
      </g>
      <g transform="rotate(-5 110 62)">
        <rect x="72" y="10" width="86" height="100" rx="8" fill="#fff" stroke="#93c5fd" strokeWidth="4" />
        <circle cx="94" cy="34" r="11" fill="#60a5fa" />
        <path d="M112 29h32M112 39h24M86 57h56M86 69h42M86 81h32M86 93h48" stroke="#93c5fd" strokeWidth="5" strokeLinecap="round" />
      </g>
      <circle cx="154" cy="68" r="24" fill="#eff6ff" fillOpacity=".75" stroke="#1e3a5f" strokeWidth="7" />
      <path d="m172 86 20 20" stroke="#1e3a5f" strokeWidth="11" strokeLinecap="round" />
    </svg>
  );
}

export function BookCover() {
  return (
    <svg className="sk-books" viewBox="0 0 220 130" aria-hidden="true">
      <g fill="#5eb8ae" opacity=".75">
        <path d="M40 126C8 114 2 82 8 62c22 8 40 32 32 64Z" />
        <path d="M46 126c-14-34-4-58 6-68 14 18 14 46-6 68Z" opacity=".7" />
        <path d="M188 126c30-14 32-42 26-56-20 8-34 28-26 56Z" />
      </g>
      <g stroke="#0f5e66" strokeWidth="3">
        <rect x="48" y="104" width="140" height="22" rx="4" fill="#0f766e" />
        <rect x="58" y="82" width="126" height="22" rx="4" fill="#99d5cf" />
        <rect x="52" y="60" width="132" height="22" rx="4" fill="#14807a" />
      </g>
      <path d="M68 111h112M76 89h100M70 67h106" stroke="#fff" strokeWidth="4" />
      <path d="M88 34v18c12 12 48 12 60 0V34Z" fill="#1e3a5f" />
      <path d="M118 6 62 28l56 22 56-22Z" fill="#14294a" />
      <path d="M160 33v24" stroke="#14294a" strokeWidth="3" />
      <circle cx="160" cy="60" r="5" fill="#14294a" />
    </svg>
  );
}
