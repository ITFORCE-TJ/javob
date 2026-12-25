export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      <rect width="30" height="30" rx="9" fill="#34D399" />
      <path
        d="M8.5 10.5a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-3.2l-3.8 3v-3h0a3 3 0 0 1-3-3z"
        fill="#08130E"
      />
      <path d="M15 10.2l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="#34D399" />
    </svg>
  );
}
