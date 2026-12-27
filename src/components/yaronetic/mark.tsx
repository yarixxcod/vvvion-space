/** The logo of VVVion. The light theme has its own colouring, so both files are here and CSS shows one. */
export function Mark({ size = 88 }: { size?: number }) {
  return (
    <span className="mark" style={{ width: size, height: size }} aria-hidden="true">
      <img className="mark-dark" src="/brand/logo.webp" width={size} height={size} alt="" decoding="async" />
      <img className="mark-light" src="/brand/logo-light.webp" width={size} height={size} alt="" decoding="async" />
    </span>
  );
}
