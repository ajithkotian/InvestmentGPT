import React from "react";
import { cn } from "@/lib/utils";

interface ResponseProps {
  children: string;
  className?: string;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.82em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={idx} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

export function Response({ children, className }: ResponseProps) {
  const blocks = children.split(/(```[\s\S]*?```)/g);

  return (
    <div className={cn("space-y-1.5 text-sm leading-relaxed", className)}>
      {blocks.map((block, idx) => {
        if (block.startsWith("```") && block.endsWith("```")) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
          return (
            <pre
              key={idx}
              className="custom-scrollbar overflow-x-auto rounded-lg border border-border bg-background/80 p-3 font-mono text-xs text-foreground"
            >
              <code>{inner}</code>
            </pre>
          );
        }

        const lines = block.split("\n").filter((l) => l.trim().length > 0);
        if (lines.length === 0) return null;

        return (
          <React.Fragment key={idx}>
            {lines.map((line, lineIdx) => {
              const trimmed = line.trim();
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={lineIdx} className="flex gap-2 pl-1">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-current opacity-60" />
                    <span>{renderInline(trimmed.replace(/^[-*]\s+/, ""))}</span>
                  </div>
                );
              }
              return <p key={lineIdx}>{renderInline(line)}</p>;
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
}
