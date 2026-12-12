import { createContext, useContext, type ReactNode } from 'react';
import styles from './PageHeading.module.css';

export const MobileNavigation = createContext<{ open(): void; canCreate: boolean } | null>(null);

interface HeadingProps {
  title: string;
  description?: string;
  children?: ReactNode;
  mobileBack?: ReactNode;
}

export function PageHeading({ title, description, children, mobileBack }: HeadingProps) {
  const navigation = useContext(MobileNavigation);
  return <header className={`page-heading ${styles.heading}`}>
    {mobileBack || (navigation && <button className={styles.mobileAction} aria-haspopup="dialog" aria-label="打开导航" type="button" onClick={navigation.open}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h13M3 18h18" /></svg>
    </button>)}
    <div className={styles.title}><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children ? <div className={styles.actions}>{children}</div> : navigation?.canCreate && <a className={styles.mobileAction} href="#new-task" aria-label="新建任务">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M10 14l1-4 8-8 3 3-8 8z" /></svg>
    </a>}
  </header>;
}
