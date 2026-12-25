// The EBAN wordmark (EB, the gold Adinkra knot, N, and the flight path). Use dark on ink backgrounds.
import logo from "@/assets/eban-logo.png";
import logoLight from "@/assets/eban-logo-light.png";

export const EbanWordmark = ({ dark = false, className = "h-9", label = false }: { dark?: boolean; className?: string; label?: boolean }) => (
  <img src={dark ? logoLight : logo} alt={label ? "EBAN" : ""} draggable={false} className={`w-auto select-none ${className}`} />
);
