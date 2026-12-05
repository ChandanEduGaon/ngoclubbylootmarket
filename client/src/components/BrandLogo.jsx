// The app's brand mark (public/brand/logo.webp). Use this everywhere the
// brand appears instead of an icon tile. The small copy (logo-256.webp) is
// served for anything up to 128px; the full file only for larger sizes.
//   size   : px (number) or omit and size it with className
//   muted  : monochrome greys, for brand marks inside games (card backs)
export const BRAND_LOGO_SRC = '/brand/logo.webp';
export const BRAND_LOGO_SMALL_SRC = '/brand/logo-256.webp';

// Faint grey brand watermark for empty list areas ("no data" states). Put it
// as the first child of a `relative isolate` container: it fills the box,
// clips itself and stays behind the content. The "NGO CLUB" lettering sits at
// 46% / 66% of the artwork, so that point is pinned to the box's centre, and
// the logo scales with the box height (capped for tall boxes).
export function BrandWatermark({ className = '' }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
      <img
        src={BRAND_LOGO_SRC}
        alt=""
        draggable={false}
        decoding="async"
        loading="lazy"
        className={`absolute left-1/2 top-1/2 h-[190%] max-h-[30rem] w-auto max-w-none -translate-x-[46%] -translate-y-[66%] select-none grayscale opacity-[0.08] mix-blend-screen ${className}`}
      />
    </span>
  );
}

export default function BrandLogo({ size, muted = false, className = '', rounded = 'rounded-[22%]', alt = 'NGO Club' }) {
  const src = size && size > 128 ? BRAND_LOGO_SRC : BRAND_LOGO_SMALL_SRC;
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      decoding="async"
      className={`block shrink-0 select-none object-cover ${rounded} ${muted ? 'grayscale opacity-80' : ''} ${className}`}
      style={size ? { width: size, height: size } : undefined}
    />
  );
}
