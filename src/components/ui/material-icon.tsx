import * as React from "react";
import { cn } from "@/lib/utils";

export interface MaterialIconProps extends React.HTMLAttributes<HTMLSpanElement> {
  name: string;
  filled?: boolean;
  size?: number;
  weight?: number;
}

export const MaterialIcon = React.forwardRef<HTMLSpanElement, MaterialIconProps>(
  ({ name, filled = false, size, weight = 400, className, style, ...props }, ref) => {
    const variationSettings = `'FILL' ${filled ? 1 : 0}, 'wght' ${filled ? Math.max(weight, 500) : weight}, 'GRAD' 0, 'opsz' ${size ?? 24}`;
    return (
      <span
        ref={ref}
        aria-hidden="true"
        className={cn("material-symbols-rounded shrink-0 select-none", filled && "filled", className)}
        style={{
          fontSize: size ? `${size}px` : undefined,
          fontVariationSettings: variationSettings,
          ...style,
        }}
        {...props}
      >
        {name}
      </span>
    );
  },
);

MaterialIcon.displayName = "MaterialIcon";

export default MaterialIcon;
