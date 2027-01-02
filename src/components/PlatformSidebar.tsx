import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  ClipboardList,
  FileText,
  FolderOpen,
  LayoutDashboard,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import './platform-sidebar.css';

const sections = [
  [
    'Command Center',
    [
      'Overview',
      'Presentation data',
      'Sponsor Analytics',
      'Administration',
      'Sites & access',
      'CRF Studio',
    ],
  ],
  [
    'Study operations',
    ['EDC', 'Monitoring', 'CTMS', 'eTMF', 'Patient portal · ePRO', 'Finance'],
  ],
  [
    'Governance & stats',
    [
      'Validation Center',
      'Audit',
      'Statistical Analysis',
      'Data Quality Center',
    ],
  ],
] as const;
type Props = {
  name: string;
  role: string;
  context: string;
  studyId: string;
  tabs: ReadonlyArray<readonly [string, LucideIcon]>;
  active: string;
  navigate: (tab: string) => void;
  back: () => void;
  studio: boolean;
  openStudio: () => void;
  commercial: boolean;
  directory: boolean;
  studies: { id: string; code: string; title: string }[];
  openStudy: (id: string) => void;
};
export default function PlatformSidebar({
  name,
  role,
  context,
  studyId,
  tabs,
  active,
  navigate,
  back,
  studio,
  openStudio,
  commercial,
  directory,
  studies,
  openStudy,
}: Props) {
  const [anchor, setAnchor] = useState('workspace');
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (studyId) return;
    function track() {
      const targets = [
        'studio',
        'commercial',
        'studies',
        'directory',
        'accounts',
      ]
        .map((k) => document.getElementById('platform-' + k))
        .filter((el): el is HTMLElement => !!el);
      const visible = targets.filter(
        (el) => el.getBoundingClientRect().top <= 90,
      );
      const last = visible[visible.length - 1];
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >=
          document.documentElement.scrollHeight - 2;
      setAnchor((previous) => {
        if (atEnd) {
          const chosen = targets.find((el) => el.id === 'platform-' + previous);
          if (chosen && chosen.getBoundingClientRect().top >= 0)
            return previous;
          return targets[targets.length - 1]?.id.slice(9) || 'workspace';
        }
        return last ? last.id.slice(9) : 'workspace';
      });
    }
    track();
    window.addEventListener('scroll', track, { passive: true });
    return () => window.removeEventListener('scroll', track);
  }, [studyId, studio, commercial, directory]);
  useEffect(() => {
    if (nav.current) nav.current.scrollTop = 0;
  }, [studyId]);
  useEffect(() => {
    if (!studyId) return;
    const el = nav.current?.querySelector<HTMLElement>('[aria-current]');
    if (el && nav.current) {
      const area = nav.current.getBoundingClientRect(),
        item = el.getBoundingClientRect();
      if (item.bottom > area.bottom || item.top < area.top)
        nav.current.scrollTop += item.top - area.top - 20;
    }
  }, [active, studyId, tabs.length]);
  function jump(id: string) {
    if (id === 'studio') openStudio();
    requestAnimationFrame(() => {
      if (id === 'workspace') window.scrollTo(0, 0);
      else
        document
          .getElementById('platform-' + id)
          ?.scrollIntoView({ block: 'start' });
      setAnchor(id);
    });
  }
  function link(
    label: string,
    Icon: LucideIcon,
    run: () => void,
    current = false,
    key = label,
  ) {
    return (
      <button
        type="button"
        key={key}
        aria-current={current ? 'page' : undefined}
        onClick={run}
      >
        <Icon size={17} />
        <span>{label}</span>
        {current && <ChevronRight size={15} />}
      </button>
    );
  }
  const groups = new Map<string, string>();
  sections.forEach(([label, items]) =>
    items.forEach((item) => groups.set(item, label)),
  );
  return (
    <aside className="platform-sidebar">
      <div className="ps-brand">
        <span className="vz-wordmark">
          <span className="sr-only">VILOKZENT</span>
        </span>
        <strong>Multi-study platform</strong>
        <div className="ps-info">{context}</div>
      </div>
      <div className="ps-profile">
        <strong>{role}</strong>
        <span>{name}</span>
      </div>
      <nav aria-label="Multi-study navigation" ref={nav}>
        <div id="vz-shortcuts" />
        {studyId ? (
          <>
            {link('Study portfolio', ArrowLeft, back)}
            {[...sections.map(([label]) => label), 'Tools'].map((group) => {
              const items = tabs.filter(
                ([label]) => (groups.get(label) || 'Tools') === group,
              );
              return items.length ? (
                <div key={group}>
                  <h3>{group}</h3>
                  {items.map(([label, Icon]) =>
                    link(
                      label === 'Overview' ? 'Command Center' : label,
                      Icon,
                      () => navigate(label),
                      active === label,
                    ),
                  )}
                </div>
              ) : null;
            })}
          </>
        ) : (
          <>
            <h3>Command Center</h3>
            {link(
              'Command Center',
              LayoutDashboard,
              () => jump('workspace'),
              anchor === 'workspace',
            )}
            {link(
              'Studies',
              ClipboardList,
              () => jump('studies'),
              anchor === 'studies',
            )}
            {studio &&
              link(
                'CRF Studio',
                FileText,
                () => jump('studio'),
                anchor === 'studio',
              )}
            {directory && (
              <>
                <h3>Organizations</h3>
                {commercial &&
                  link(
                    'Company management',
                    Building2,
                    () => jump('commercial'),
                    anchor === 'commercial',
                  )}
                {link(
                  'Organization directory',
                  FolderOpen,
                  () => jump('directory'),
                  anchor === 'directory',
                )}
                {link(
                  'Sponsor accounts',
                  Users,
                  () => jump('accounts'),
                  anchor === 'accounts',
                )}
              </>
            )}
            {!!studies.length && (
              <>
                <h3>Study workspaces</h3>
                {studies.map((s) =>
                  link(
                    s.code + ' · ' + s.title,
                    FolderOpen,
                    () => openStudy(s.id),
                    false,
                    s.id,
                  ),
                )}
              </>
            )}
          </>
        )}
      </nav>
      <footer>
        <ShieldCheck size={16} /> Staging · Test data only
      </footer>
    </aside>
  );
}
