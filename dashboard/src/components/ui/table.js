import { cn } from "@/lib/cn";

export function Table({ className, children }) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", className)}>{children}</table>
    </div>
  );
}

export function Th({ className, children, ...props }) {
  return (
    <th
      scope="col"
      className={cn("border-b border-line bg-paper/60 px-5 py-2.5 text-start text-[13px] font-medium text-muted", className)}
      {...props}
    >
      {children}
    </th>
  );
}

export function Td({ className, children, ...props }) {
  return (
    <td className={cn("border-b border-line px-5 py-3 align-middle", className)} {...props}>
      {children}
    </td>
  );
}
