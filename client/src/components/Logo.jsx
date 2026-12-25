/** The VIDYORA brand: the full logo (white plate, so it reads on dark and light pages) or the V mark alone. */
export function Logo({ variant = 'full', height = 44, plate = false, className = '', alt = 'VIDYORA' }) {
  if (variant === 'icon') return <img src="/vidyora-icon.png" alt={alt} height={height} style={{ height, width: 'auto', display: 'block' }} className={className} />;
  const img = <img src="/vidyora-logo.png" alt={alt} style={{ height, width: 'auto', display: 'block' }} className={className} />;
  return plate ? <span className="logo-plate">{img}</span> : img;
}
/** Small round app mark for sidebars and headers. */
export const LogoMark = ({ size = 40 }) => <span className="logo-mark" style={{ width: size, height: size }}><img src="/vidyora-icon.png" alt="VIDYORA" /></span>;
