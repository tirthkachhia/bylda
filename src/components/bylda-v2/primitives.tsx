import {
  cloneElement,
  isValidElement,
  useId,
  useEffect,
  useRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useWorkspace, type Destination } from "./context";
export function Action({
  ref,
  children,
  onClick,
  primary = false,
  disabled = false,
  type = "button",
}: {
  ref?: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      ref={ref}
      type={type}
      className={`b2-button ${primary ? "b2-primary" : ""}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
export function Go({
  children,
  area,
  view,
  id,
}: {
  children: ReactNode;
  area: Destination;
  view?: string;
  id?: string;
}) {
  const { go } = useWorkspace();
  return (
    <button className="b2-link" onClick={() => go(area, view, id)}>
      {children} <span aria-hidden="true">›</span>
    </button>
  );
}
export function Section({
  title,
  meta,
  children,
  action,
}: {
  title: string;
  meta?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="b2-section">
      <header className="b2-section-heading">
        <h2>{title}</h2>
        {meta && <span className="b2-meta">{meta}</span>}
        <span className="b2-spacer" />
        {action}
      </header>
      {children}
    </section>
  );
}
export function Tabs({
  items,
  value,
  onChange,
  label = "Views",
  orientation = "horizontal",
}: {
  items: string[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  orientation?: "horizontal" | "vertical";
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Restore a linked tab without moving the surrounding page.
    const strip = list.current;
    const active = strip?.querySelector('[aria-selected="true"]');
    if (!strip || !active || orientation !== "horizontal") return;
    const bounds = strip.getBoundingClientRect();
    const tab = active.getBoundingClientRect();
    if (tab.left < bounds.left) strip.scrollLeft += tab.left - bounds.left;
    else if (tab.right > bounds.right) strip.scrollLeft += tab.right - bounds.right;
  }, [orientation, value]);
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      aria-orientation={orientation}
      className="b2-tabs"
    >
      {items.map((item, i) => (
        <button
          key={item}
          role="tab"
          aria-selected={value === item}
          tabIndex={value === item ? 0 : -1}
          onClick={() => onChange(item)}
          onKeyDown={(e) => {
            if (
              ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)
            ) {
              e.preventDefault();
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? items.length - 1
                    : (i + (["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1) + items.length) %
                      items.length;
              onChange(items[next]);
              (e.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
            }
          }}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
export function Modal({
  title,
  description,
  returnFocus,
  open,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  returnFocus?: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent
        className="b2-modal"
        {...(!description && { "aria-describedby": undefined })}
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.current;
          if (!target?.isConnected) return;
          event.preventDefault();
          target.focus({ preventScroll: true });
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Empty({
  title = "No evidence available yet",
  children,
  action,
}: {
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="b2-empty">
      <h2>{title}</h2>
      <p>{children ?? ""}</p>
      {action}
    </section>
  );
}
export function Notice({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "warning" | "error";
}) {
  return (
    <p className={`b2-notice b2-${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>, { id })
    : children;
  return (
    <div className="b2-field">
      <label htmlFor={id}>{label}</label>
      {control}
    </div>
  );
}
