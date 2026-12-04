import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { t, useI18n } from "./i18n";
import { createPortal } from "react-dom";

type Option = { value: string | number; label: string };

export function Select({ label, value, options, onChange, disabled = false, className = "" }: {
  label: string;
  value: string | number;
  options: Option[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  useI18n();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const selected = options.findIndex((item) => String(item.value) === String(value));

  function show(index = Math.max(selected, 0)) {
    if (disabled || options.length === 0) return;
    setActive(index);
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(String(option.value));
    setOpen(false);
    trigger.current?.focus();
  }

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const contentHeight = options.length * 32 + 8;
    const down = below >= Math.min(contentHeight, 280) || below >= above;
    const maxHeight = Math.max(32, Math.min(280, down ? below : above));
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - 16);
    setPlacement({
      top: down ? rect.bottom + 4 : rect.top - Math.min(contentHeight, maxHeight) - 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
      maxHeight,
    });
  }, [open, options.length]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelectorAll<HTMLElement>('[role="option"]')[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active, placement]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
    };
    const scroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [open]);

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      else setActive((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      show(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) choose(active);
      else show();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      search.current = { text: now - search.current.time < 700 ? search.current.text + event.key : event.key, time: now };
      const match = options.findIndex((item) => item.label.toLowerCase().startsWith(search.current.text.toLowerCase()));
      if (match >= 0) show(match);
    }
  }

  return <>
    <button ref={trigger} type="button" role="combobox" aria-label={label || t("common.select")} aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${active}` : undefined}
      className={`select-trigger ${className}`} disabled={disabled} onKeyDown={keyDown}
      onBlur={() => setOpen(false)} onClick={() => open ? setOpen(false) : show()}>
      <span>{options[selected]?.label || t("common.select")}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6 3.5 3.5L11.5 6" /></svg>
    </button>
    {open && placement && createPortal(
      <div ref={menu} id={id} role="listbox" aria-label={label || t("common.select")} className="select-menu" style={placement}>
        {options.map((option, index) => <div key={String(option.value)} id={`${id}-${index}`} role="option"
          aria-selected={index === selected} className={index === active ? "select-option active" : "select-option"}
          onPointerMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(index)}>
          <span>{option.label}</span>{index === selected && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" /></svg>}
        </div>)}
      </div>, document.body,
    )}
  </>;
}
