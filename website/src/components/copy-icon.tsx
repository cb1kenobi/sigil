/** Two sheets, or a check once it is copied: what both copy buttons draw. */
export function CopyIcon({ copied }: { copied: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={copied ? 2 : 1.5}
      viewBox="0 0 16 16"
    >
      {copied ? (
        <path d="M2.5 8.5l3.5 3.5 7.5-8" />
      ) : (
        <>
          <path d="M5.5 5.5h8v8h-8z" />
          <path d="M10.5 5.5v-3h-8v8h3" />
        </>
      )}
    </svg>
  );
}
