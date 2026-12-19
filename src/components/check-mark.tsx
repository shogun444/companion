export function CheckMark({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" style={{ verticalAlign: "-2px", flexShrink: 0 }}>
      <rect x="2" y="2" width="16" height="16" rx="4" fill="#007aff" />
      <path d="m5.5 10 3 3 6-6" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
