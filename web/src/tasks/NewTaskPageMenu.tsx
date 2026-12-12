import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DismissibleDetails } from '../components/DismissibleDetails.js';
import styles from './NewTaskPageMenu.module.css';

const paths = {
  inspect: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6M10 7v3m0 3v.1',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  test: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 9 3 3 7-7',
  folder: 'M3 8h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l3 4',
  device: 'M5 4h14a2 2 0 0 1 2 2v10H3V6a2 2 0 0 1 2-2ZM2 19h20',
  branch: 'M6 3v12m0 0c0-5 12 0 12-7M3 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0m12-13a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
  chevron: 'm7 10 5 5 5-5',
  add: 'M12 4v16M4 12h16',
  send: 'M12 20V4m-7 7 7-7 7 7',
  close: 'm6 6 12 12m0-12L6 18',
  reset: 'M4 4v6h6m-6 0a8 8 0 1 1 1 7',
  effort: 'm14 2-11 12h8l-1 8 11-12h-8z'
};

export function TaskIcon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

interface ConfigMenuProps {
  className: string;
  label: string;
  title: string;
  summary: ReactNode;
  children: ReactNode;
  panelClassName?: string;
  onOpen?(): void;
}

export function ConfigMenu({ className, label, title, summary, children, panelClassName = '', onOpen }: ConfigMenuProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [screen] = useState(() => window.matchMedia?.('(max-width: 860px)'));
  const [mobile, setMobile] = useState(screen?.matches);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { if (expanded) dialog.current?.showModal(); }, [expanded]);
  useEffect(() => {
    if (!screen) return;
    const update = () => { setExpanded(false); setMobile(screen.matches); };
    screen.addEventListener('change', update);
    return () => screen.removeEventListener('change', update);
  }, [screen]);

  // Configuration inputs belong to the composer form. Enter must never send the draft.
  function handleKey(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
    if (event.key === 'Escape' && event.currentTarget instanceof HTMLDetailsElement && event.currentTarget.open) {
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }
  }

  const panel = <div className={`tc-config-panel ${styles.panel} ${panelClassName}`}>{children}</div>;
  if (!mobile) return <DismissibleDetails className={`${className} ${styles.menu}`} name="create-config" onKeyDown={handleKey} onToggle={event => { if (event.currentTarget.open) onOpen?.(); }}>
    <summary aria-label={label}>{summary}</summary>{panel}
  </DismissibleDetails>;

  return <div className={`${className} ${styles.menu}`}>
    <button type="button" className={styles.trigger} aria-label={label} aria-haspopup="dialog" aria-expanded={expanded} onClick={() => { setExpanded(true); onOpen?.(); }}>{summary}</button>
    {expanded && <dialog ref={dialog} className={styles.sheet} aria-label={title} onKeyDown={handleKey} onClose={() => setExpanded(false)}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <header><strong>{title}</strong><button type="button" onClick={() => dialog.current?.close()}>完成</button></header>
      {panel}
    </dialog>}
  </div>;
}
