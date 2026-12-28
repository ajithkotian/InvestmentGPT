import { cn } from "@/lib/utils";

interface ShimmeringTextProps {
  text: string;
  className?: string;
  active?: boolean;
}

export function ShimmeringText({
  text,
  className,
  active = true,
}: ShimmeringTextProps) {
  return (
    <span
      className={cn(
        "inline-block font-medium tracking-tight",
        active ? "shimmer-text" : "text-muted-foreground",
        className
      )}
    >
      {text}
    </span>
  );
}
