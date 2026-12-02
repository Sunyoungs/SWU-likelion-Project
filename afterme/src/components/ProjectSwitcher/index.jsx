import React, { useEffect, useId, useRef, useState } from 'react';
import RoleBadge from '../RoleBadge';
import Arrow1 from '../../assets/images/Main_arrow1.svg';
import Arrow2 from '../../assets/images/Main_arrow2.svg';
import styles from './ProjectSwitcher.module.css';

// 역할 뱃지 순서 (전임자이면서 후임자면 둘 다 보여 준다)
const ROLE_ORDER = ['PREDECESSOR', 'SUCCESSOR'];
const rolesOf = (project) => ROLE_ORDER.filter((r) => project.myRoles?.includes(r));

const Roles = ({ project }) => (
  <span className={styles.roles}>
    {rolesOf(project).map((r) => (
      <RoleBadge key={r} role={r} size="sm" />
    ))}
  </span>
);

// 사이드바 위쪽: 퀴즈·Q&A 메뉴가 어느 인수인계를 가리키는지 보여 주고, 다른 인수인계로 바꾼다.
// projects: normalizeHandover 결과 목록 / currentId: 지금 인수인계 id(문자열) / onSelect(id)
const ProjectSwitcher = ({ projects, currentId, onSelect }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const listId = useId();
  const current = projects.find((p) => String(p.projectId) === currentId);

  // 바깥을 누르거나 Esc를 누르면 닫는다
  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  if (!current) return null;

  const select = (id) => {
    setOpen(false);
    if (id !== currentId) onSelect(id);
  };

  return (
    <div className={styles.switcher} ref={rootRef}>
      <button
        type="button"
        className={styles.current}
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`현재 인수인계: ${current.title}. 다른 인수인계로 바꾸기`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.caption}>현재 인수인계</span>
        <span className={styles.titleRow}>
          <span className={styles.title}>{current.title}</span>
          <img src={open ? Arrow1 : Arrow2} alt="" className={styles.arrow} />
        </span>
        <Roles project={current} />
      </button>

      {open && (
        <ul id={listId} className={styles.list} aria-label="인수인계 선택">
          {projects.map((p) => {
            const id = String(p.projectId);
            const selected = id === currentId;
            return (
              <li key={id}>
                <button
                  type="button"
                  className={`${styles.option} ${selected ? styles.selected : ''}`}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => select(id)}
                >
                  <span className={styles.optionTitle}>{p.title}</span>
                  <Roles project={p} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default ProjectSwitcher;
