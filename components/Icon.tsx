import { ICONS, type IconName } from "./icons.generated";

export function Icon({ name, className = "i", label }: { name: IconName; className?: string; label?: string }) {
  const ic = ICONS[name];
  return (
    <span className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: `<svg viewBox="${ic.viewBox}" xmlns="http://www.w3.org/2000/svg">${ic.markup}</svg>` }} />
  );
}
