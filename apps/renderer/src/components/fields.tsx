import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cls } from '../util';

/** Campo numérico: digite e Enter/blur para aplicar, ou arraste o rótulo para ajustar. */
export function NumberField({
  label,
  value,
  onCommit,
  step = 1,
  min,
  max,
  unit,
  decimals = 2,
  extra,
  disabled,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  decimals?: number;
  extra?: ReactNode;
  disabled?: boolean;
}) {
  const fmt = (v: number) => String(Math.round(v * 10 ** decimals) / 10 ** decimals);
  const [text, setText] = useState(fmt(value));
  const [scrub, setScrub] = useState<number | null>(null);
  useEffect(() => setText(fmt(value)), [value]);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = (v: number) => {
    if (!Number.isFinite(v)) return setText(fmt(value));
    const c = clamp(v);
    setText(fmt(c));
    if (Math.abs(c - value) > 1e-9) onCommit(c);
  };
  const drag = useRef<{ x: number; v: number } | null>(null);
  return (
    <label className={cls('field', disabled && 'disabled')}>
      <span
        className="field-label scrub"
        title="Arraste para ajustar"
        onMouseDown={(e) => {
          if (disabled) return;
          e.preventDefault();
          drag.current = { x: e.clientX, v: value };
          const move = (ev: MouseEvent) => {
            const d = drag.current!;
            const nv = clamp(d.v + Math.round((ev.clientX - d.x) / 2) * step * (ev.shiftKey ? 10 : 1));
            setScrub(nv);
            setText(fmt(nv));
          };
          const up = (ev: MouseEvent) => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
            const d = drag.current!;
            drag.current = null;
            setScrub(null);
            const nv = clamp(d.v + Math.round((ev.clientX - d.x) / 2) * step * (ev.shiftKey ? 10 : 1));
            if (nv !== value) onCommit(nv);
          };
          window.addEventListener('mousemove', move);
          window.addEventListener('mouseup', up);
        }}
      >
        {label}
      </span>
      <span className="field-input">
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={scrub !== null ? fmt(scrub) : text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit(parseFloat(text.replace(',', '.')))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setText(fmt(value));
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              commit(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
            }
          }}
        />
        {unit && <em>{unit}</em>}
      </span>
      {extra}
    </label>
  );
}

/** Slider que aplica a alteração ao soltar (uma entrada no histórico por ajuste). */
export function SliderField({
  label,
  value,
  min,
  max,
  step,
  onCommit,
  format,
  neutral,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (v: number) => void;
  format?: (v: number) => string;
  neutral?: number;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const done = () => v !== value && onCommit(v);
  return (
    <label className="field slider">
      <span className="field-label" onDoubleClick={() => neutral !== undefined && onCommit(neutral)} title={neutral !== undefined ? 'Duplo clique para redefinir' : undefined}>
        {label}
      </span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => setV(parseFloat(e.target.value))} onPointerUp={done} onKeyUp={done} onBlur={done} />
      <span className="slider-val">{format ? format(v) : v}</span>
    </label>
  );
}

export function ColorField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-input color">
        <input type="color" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onPointerUp={() => v !== value && onCommit(v)} />
        <code>{v}</code>
      </span>
    </label>
  );
}

export function SelectField<T extends string>({ label, value, options, onCommit }: { label: string; value: T; options: [T, string][]; onCommit: (v: T) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={(e) => onCommit(e.target.value as T)}>
        {options.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Toggle({ label, value, onCommit }: { label: string; value: boolean; onCommit: (v: boolean) => void }) {
  return (
    <label className="field toggle">
      <span className="field-label">{label}</span>
      <button className={cls('switch', value && 'on')} onClick={(e) => { e.preventDefault(); onCommit(!value); }} role="switch" aria-checked={value}>
        <span />
      </button>
    </label>
  );
}

export function TextArea({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="field col">
      <span className="field-label">{label}</span>
      <textarea rows={3} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === 'Enter' && e.ctrlKey && (e.target as HTMLTextAreaElement).blur()} />
    </label>
  );
}

export function TextInput({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input type="text" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </label>
  );
}

export function Section({ title, children, defaultOpen = true, right }: { title: string; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cls('section', open && 'open')}>
      <div className="section-head" onClick={() => setOpen(!open)}>
        <span className="caret">{open ? '▾' : '▸'}</span>
        <span>{title}</span>
        <span className="flex1" />
        <span onClick={(e) => e.stopPropagation()}>{right}</span>
      </div>
      {open && <div className="section-body">{children}</div>}
    </div>
  );
}
