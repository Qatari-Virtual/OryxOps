const TEARS = [
  "left-[30%] top-[70%] w-4",
  // Later, so the two do not fall in step.
  "left-[39%] top-[53%] w-5 [animation-delay:1.2s]",
];

/** The logo mark with its head hung and two tears falling: nothing is assigned. */
export function SadOryx() {
  return (
    <div data-testid="sad-oryx" aria-hidden="true" className="relative w-36 -rotate-[18deg]">
      <img src="/logo_only_colored.webp" alt="" className="w-full dark:hidden" />
      <img src="/logo_only_white.webp" alt="" className="hidden w-full dark:block" />
      {TEARS.map((position) => (
        <svg
          key={position}
          viewBox="-2 -2 14 18"
          className={`animate-tear absolute text-sky-400 ${position}`}
        >
          <path
            d="M5 0C5 0 0 6.5 0 9a5 5 0 0 0 10 0C10 6.5 5 0 5 0Z"
            fill="currentColor"
            stroke="white"
            strokeWidth="1.6"
          />
        </svg>
      ))}
    </div>
  );
}
