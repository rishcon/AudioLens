import { Check, ChevronRight, CircleAlert, Clock, Pause, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { readPrefs, type Theme } from '../core/prefs';
import type { AudioRecord } from '../core/session/types';
import { statusText } from './labels';

export function applyTheme(theme: Theme = readPrefs().theme): void {
  if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
}
applyTheme();
addEventListener('storage', () => applyTheme());

export function IconButton({ icon: I, label, badge, ...rest }: { icon: LucideIcon; label: string; badge?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="icon-button" aria-label={label} title={label} {...rest}><I size={20} strokeWidth={1.75} />{badge && <span className="dot" />}</button>;
}

export function Ring({ value, size = 22 }: { value: number | null; size?: number }) {
  const r = size / 2 - 2, c = 2 * Math.PI * r;
  return (
    <svg className="ring" width={size} height={size} data-unknown={value === null} role="img" aria-label={value === null ? 'Выполняется' : `${Math.round(value * 100)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} /><circle cx={size / 2} cy={size / 2} r={r} strokeDasharray={c} strokeDashoffset={c * (1 - (value ?? 0.25))} />
    </svg>
  );
}

export const progressOf = (r: AudioRecord) => (r.duration && r.status !== 'preparing' ? Math.min(1, r.processed / r.duration) : null);

export function StatusMark({ record: r }: { record: AudioRecord }) {
  if (r.status === 'transcribing' || r.status === 'preparing') return <Ring value={progressOf(r)} />;
  const icon = { done: Check, queued: Clock, paused: Pause, error: CircleAlert, unavailable: CircleAlert, awaiting: null, cancelled: X }[r.status];
  const I = icon;
  return <span className="mark" data-status={r.status} role="img" aria-label={statusText[r.status]}>{I && <I size={14} strokeWidth={2.5} />}</span>;
}

export function Segmented<T extends string>({ items, value, onChange, label, tabs = false }: { items: readonly (readonly [T, string, number?])[]; value: T; onChange(v: T): void; label: string; tabs?: boolean }) {
  const at = items.findIndex(([v]) => v === value);
  return (
    <div className="segmented" role={tabs ? 'tablist' : 'radiogroup'} aria-label={label} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {at >= 0 && <span className="thumb" style={{ width: `calc((100% - 4px) / ${items.length})`, transform: `translateX(${at * 100}%)` }} />}
      {items.map(([v, text, badge]) => (
        <button key={v} type="button" role={tabs ? 'tab' : 'radio'} {...(tabs ? { 'aria-selected': v === value } : { 'aria-checked': v === value })} onClick={() => onChange(v)}>{text}{badge ? <span className="badge">{badge}</span> : null}</button>
      ))}
    </div>
  );
}

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange(v: boolean): void }) {
  return <label className="cell"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>;
}

/** iOS-style inset list. */
export function Group({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return <section className="group">{title && <h3>{title}</h3>}<div className="cells">{children}</div>{note && <p className="note">{note}</p>}</section>;
}
export function Cell({ label, hint, children, onClick, danger }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; onClick?(): void; danger?: boolean }) {
  const body = <><span>{label}{hint && <small>{hint}</small>}</span>{children}{onClick && !danger && <ChevronRight className="chevron" size={16} />}</>;
  return onClick ? <button type="button" className="cell" data-danger={danger} onClick={onClick}>{body}</button> : <div className="cell">{body}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="sheet-body"><header><h2>{title}</h2><IconButton icon={X} label="Закрыть" onClick={() => ref.current?.close()} /></header>{children}</div>
    </dialog>
  );
}

export function Confirm({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm(): void; onClose(): void }) {
  return <Sheet title={title} onClose={onClose}><p>{text}</p><div className="buttons"><button type="button" onClick={onClose}>Оставить</button><button type="button" className="danger" onClick={() => { onConfirm(); onClose(); }}>{action}</button></div></Sheet>;
}

/**
 * For every text control. Without it the browser copies typed text to its tab-restore files on disk
 * and may send it to a cloud spelling service.
 */
export const secret = { autoComplete: 'off', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'off' } as const;

/** Text field that reports a finished value: on Enter or when focus leaves. */
export function Field({ value, onCommit, ...rest }: { value: string; onCommit(v: string): void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return <input {...secret} {...rest} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== value) onCommit(text.trim()); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
