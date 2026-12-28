import * as React from "react";
import { cn } from "@/lib/utils";

interface MessageProps extends React.HTMLAttributes<HTMLDivElement> {
  from: "user" | "assistant" | "system";
}

export function Message({
  from,
  className,
  children,
  ...props
}: MessageProps) {
  if (from === "system") {
    return (
      <div
        className={cn(
          "flex w-full items-center justify-center py-1 animate-fade-in-up",
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "group flex w-full gap-2.5 animate-fade-in-up",
        from === "user" ? "flex-row-reverse" : "flex-row",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

interface MessageAvatarProps {
  children: React.ReactNode;
  variant?: "user" | "assistant";
  className?: string;
}

export function MessageAvatar({
  children,
  variant = "assistant",
  className,
}: MessageAvatarProps) {
  return (
    <div
      className={cn(
        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium",
        variant === "user"
          ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-500 dark:text-emerald-300"
          : "border-sky-500/30 bg-sky-500/12 text-sky-600 dark:text-sky-300",
        className
      )}
    >
      {children}
    </div>
  );
}

interface MessageContentProps extends React.HTMLAttributes<HTMLDivElement> {
  from: "user" | "assistant";
  interrupted?: boolean;
}

export function MessageContent({
  from,
  interrupted,
  className,
  children,
  ...props
}: MessageContentProps) {
  return (
    <div
      className={cn(
        "max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed transition-colors",
        from === "user"
          ? "rounded-tr-sm bg-foreground text-background"
          : "rounded-tl-sm border border-border/80 bg-muted/65 text-foreground",
        interrupted &&
          from === "assistant" &&
          "border-amber-500/45 bg-amber-500/8",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
