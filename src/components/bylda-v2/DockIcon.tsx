/** Navigation symbols from the master design: home, waveform, linked observations, publication. */
export function DockIcon({ destination }: { destination: string }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {destination === "home" ? (
        <path d="M2 7L8 2L14 7V14H10V10H6V14H2V7Z" />
      ) : destination === "calls" ? (
        <path d="M1.333 6.667v2.666M4 4v8M6.667 2v12M9.333 5.333v5.334M12 3.333v9.334M14.667 6.667v2.666" />
      ) : destination === "intelligence" ? (
        <>
          <path d="m4.3 4.4 6.8 2M11.4 8.4l-4.8 3.2M5 10.9 3.6 5.2" />
          <circle cx="3.2" cy="3.7" r="1.7" />
          <circle cx="12.7" cy="7" r="1.7" />
          <circle cx="5.3" cy="12.7" r="1.7" />
        </>
      ) : (
        <>
          <path d="M9.333 1.333H4a1.333 1.333 0 0 0-1.333 1.334v10.666A1.333 1.333 0 0 0 4 14.667h8a1.333 1.333 0 0 0 1.333-1.334v-8l-4-4Z" />
          <path d="M9.333 1.333v4h4M5.333 8.667h5.334M5.333 11.333h4" />
        </>
      )}
    </svg>
  );
}
