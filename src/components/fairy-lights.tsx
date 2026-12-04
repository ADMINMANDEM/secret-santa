// A server component on purpose: it's just markup, and the twinkle is CSS (see globals.css).
// Offsets come from the index, so there's no randomness to trip prerendering.
export function FairyLights() {
  return (
    <ul className="lights" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <li key={i} style={{ "--i": i } as React.CSSProperties} />
      ))}
    </ul>
  );
}
