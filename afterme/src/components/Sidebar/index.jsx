import React, { useEffect, useState } from 'react';
import { NavLink, matchPath, useLocation, useNavigate } from 'react-router-dom';
import styles from './Sidebar.module.css';
import ProjectSwitcher from '../ProjectSwitcher';
import { getUnreadCount, onUnreadCount } from '../../api/notification';
import { HANDOVERS_CHANGED, fetchHandovers } from '../../api/handoverApi';
import Arrow1 from '../../assets/images/Main_arrow1.svg';
import Arrow2 from '../../assets/images/Main_arrow2.svg';
import Bar from '../../assets/images/Main_lnbBar.svg';
import BarActive from '../../assets/images/Main_lnbBarActive.svg';

// 마지막으로 본 인수인계 id (새로고침 후에도 퀴즈·Q&A 메뉴가 같은 인수인계로 가도록)
const LAST_PROJECT_KEY = 'lastProjectId';
const readLastProjectId = () => {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
};
const saveLastProjectId = (id) => {
  try {
    if (id) localStorage.setItem(LAST_PROJECT_KEY, id);
    else localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    /* 저장 실패는 무시 (메뉴 이동에만 쓰는 값) */
  }
};

// 경로 → 소속 메뉴 그룹 판별
const getCurrentGroup = (pathname) => {
  if (matchPath('/handovers/:projectId/questions/*', pathname)) return 'qna';
  if (matchPath('/handovers/*', pathname)) return 'handover';
  return null;
};

// /handovers/:projectId/... 에서 projectId 추출 (/handovers/create 는 제외)
const getProjectId = (pathname) => {
  const match = matchPath('/handovers/:projectId/*', pathname);
  const projectId = match?.params.projectId;
  return projectId && projectId !== 'create' ? projectId : null;
};

const subItemClass = (isActive) =>
  isActive ? `${styles.subItem} ${styles.activeSub}` : styles.subItem;

const groupClass = (isOpen) =>
  isOpen ? `${styles.menuGroup} ${styles.open}` : styles.menuGroup;

const headerClass = (isActive) =>
  isActive ? `${styles.menuHeader} ${styles.activeHeader}` : styles.menuHeader;

// 메뉴 카드 왼쪽의 세로 막대 + 메뉴 이름 (활성 메뉴는 그라데이션 막대)
const MenuLabel = ({ label, isActive }) => (
  <span className={styles.label}>
    <img src={isActive ? BarActive : Bar} alt="" className={styles.bar} />
    {label}
  </span>
);

const MenuToggle = ({ label, isOpen, isActive, onToggle, controlsId }) => (
  <button
    type="button"
    className={headerClass(isActive || isOpen)}
    aria-expanded={isOpen}
    aria-controls={controlsId}
    onClick={onToggle}
  >
    {/* 그라데이션 막대는 펼침과 상관없이 하위 메뉴 화면에 있을 때만 */}
    <MenuLabel label={label} isActive={isActive} />
    <span className={styles.arrow}>
      <img src={isOpen ? Arrow1 : Arrow2} alt="" />
    </span>
  </button>
);

// 하위 메뉴: 접혀 있어도 렌더링해 두고 높이를 애니메이션한다.
// 접힌 동안에는 inert로 탭 이동·스크린리더 대상에서 뺀다.
const SubMenu = ({ id, isOpen, children }) => (
  <div id={id} className={styles.subMenu} inert={!isOpen}>
    <div className={styles.subMenuClip}>
      <div className={styles.subList}>{children}</div>
    </div>
  </div>
);

const Sidebar = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const currentGroup = getCurrentGroup(pathname);
  const urlProjectId = getProjectId(pathname);

  // 내가 참여 중인 인수인계 목록 (GET /handovers). 상단 인수인계 선택에 쓰고, 메뉴가 갈 인수인계를 고를 때도 쓴다.
  // 처음 열 때, 프로젝트 밖 화면(목록·알림 등)으로 올 때, 목록이 바뀌었을 때(HANDOVERS_CHANGED) 다시 불러온다.
  const [projects, setProjects] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener(HANDOVERS_CHANGED, reload);
    return () => window.removeEventListener(HANDOVERS_CHANGED, reload);
  }, []);
  const refetchKey = urlProjectId ? 'in-project' : pathname;
  useEffect(() => {
    let cancelled = false;
    fetchHandovers()
      .then((list) => !cancelled && setProjects(list))
      .catch(() => {}); // 실패하면 이전 값 유지
    return () => {
      cancelled = true;
    };
  }, [refetchKey, reloadKey]);

  // 퀴즈·Q&A 메뉴가 갈 인수인계
  // - URL에 projectId가 있으면 그 값 (그리고 기억해 둠)
  // - 없으면 기억한 id가 목록에 있으면 그 값, 아니면 첫 번째
  // - 목록이 비어 있으면 null → 메뉴는 인수인계 목록(/handovers)으로 보낸다 (없는 id로 요청하지 않음)
  const [lastProjectId, setLastProjectId] = useState(() => urlProjectId ?? readLastProjectId());
  useEffect(() => {
    if (urlProjectId) {
      setLastProjectId(urlProjectId);
      saveLastProjectId(urlProjectId);
      return;
    }
    if (!projects) return;
    const ids = projects.map((h) => h.projectId).filter((id) => id != null).map(String);
    const remembered = readLastProjectId();
    const next = ids.includes(remembered) ? remembered : ids[0] ?? null;
    setLastProjectId(next);
    saveLastProjectId(next);
  }, [urlProjectId, projects]);
  const projectId = urlProjectId ?? lastProjectId;

  // 다른 인수인계를 고르면: 프로젝트 화면 안이면 같은 메뉴(문서·Q&A·퀴즈)로 옮기고,
  // 목록·알림처럼 프로젝트 밖 화면이면 이동하지 않고 퀴즈·Q&A 메뉴가 갈 곳만 바꾼다.
  // 질문 등록 화면은 고른 인수인계의 질문 등록 화면으로 옮긴다 (전임자면 그 화면에서 '후임자만 등록' 안내).
  // 질문 상세·수정, 퀴즈 응시·결과처럼 특정 항목 화면은 그 인수인계에 같은 항목이 없으니 메뉴 첫 화면으로 간다.
  const switchProject = (id) => {
    setLastProjectId(id);
    saveLastProjectId(id);
    if (!urlProjectId) return;
    const [, , , section, sub] = pathname.split('/');
    const target = projects?.find((p) => String(p.projectId) === id);
    const canSeeStatus = target?.myRoles?.includes('PREDECESSOR');
    let next =
      ['documents', 'questions', 'quizzes'].includes(section) || (section === 'status' && canSeeStatus)
        ? section
        : 'documents';
    if (section === 'questions' && sub === 'create') next = 'questions/create';
    navigate(`/handovers/${id}/${next}`);
  };

  // 펼침 상태: 현재 경로가 속한 메뉴를 기본으로 열고, 다른 메뉴로 이동하면 그 메뉴를 연다
  const [isHandoverOpen, setIsHandoverOpen] = useState(currentGroup !== 'qna');
  const [isQnAOpen, setIsQnAOpen] = useState(currentGroup === 'qna');
  useEffect(() => {
    if (currentGroup === 'handover') setIsHandoverOpen(true);
    if (currentGroup === 'qna') setIsQnAOpen(true);
  }, [currentGroup]);

  // 안 읽은 알림 개수: 처음 열 때·화면 이동할 때·창으로 돌아올 때 다시 센다.
  // 알림 센터에서 읽음 처리하면 그 화면이 보내는 개수로 바로 바꾼다.
  const [unreadCount, setUnreadCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      getUnreadCount()
        .then((count) => !cancelled && setUnreadCount(count))
        .catch(() => {}); // 실패하면 이전 값 유지 (빨간 점은 장식이라 오류를 띄우지 않음)
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
    };
  }, [pathname]);
  useEffect(() => onUnreadCount(setUnreadCount), []);

  // 참여 중인 인수인계가 없으면 퀴즈·Q&A 메뉴는 목록으로 보낸다 (활성 표시는 하지 않음)
  const hasProject = Boolean(projectId);
  const quizzesPath = hasProject ? `/handovers/${projectId}/quizzes` : '/handovers';
  const questionsPath = hasProject ? `/handovers/${projectId}/questions` : '/handovers';
  const questionCreatePath = hasProject ? `${questionsPath}/create` : '/handovers';
  const isQuestionCreate = hasProject && Boolean(matchPath(questionCreatePath, pathname));
  const projectSubClass = (isActive) => subItemClass(hasProject && isActive);
  // 참여 중인 인수인계가 없을 때 퀴즈·Q&A 메뉴를 누르면 이동하지 않고 안내만 띄운다
  const guardNoProject = (e) => {
    if (hasProject) return;
    e.preventDefault();
    alert('아직 참여 중인 인수인계가 없어요.\n인수인계를 생성하거나 초대 코드로 참여해 주세요.');
  };
  const isHandoverSubPage = Boolean(matchPath('/handovers/:projectId/documents/*', pathname) || matchPath('/handovers/:projectId/status', pathname));

  return (
    <aside className={styles.sidebar}>
      {projects?.length > 0 && (
        <ProjectSwitcher projects={projects} currentId={projectId} onSelect={switchProject} />
      )}
      <div className={groupClass(isHandoverOpen)}>
        <MenuToggle
          label="인수인계"
          isOpen={isHandoverOpen}
          isActive={currentGroup === 'handover'}
          onToggle={() => setIsHandoverOpen((open) => !open)}
          controlsId="sidebar-handover-menu"
        />
        <SubMenu id="sidebar-handover-menu" isOpen={isHandoverOpen}>
          <NavLink end to="/handovers" className={({ isActive }) => subItemClass(isActive || isHandoverSubPage)}>
            인수인계 목록
          </NavLink>
          <NavLink end to="/handovers/create" className={({ isActive }) => subItemClass(isActive)}>
            인수인계 생성
          </NavLink>
          <NavLink to={quizzesPath} onClick={guardNoProject} className={({ isActive }) => projectSubClass(isActive)}>
            인수인계 퀴즈
          </NavLink>
        </SubMenu>
      </div>
      <div className={groupClass(isQnAOpen)}>
        <MenuToggle
          label="Q&A"
          isOpen={isQnAOpen}
          isActive={currentGroup === 'qna'}
          onToggle={() => setIsQnAOpen((open) => !open)}
          controlsId="sidebar-qna-menu"
        />
        <SubMenu id="sidebar-qna-menu" isOpen={isQnAOpen}>
          {/* 질문 상세·수정 화면에서도 '질문 목록' 활성, 등록 화면만 '질문 등록' 활성 */}
          <NavLink
            to={questionsPath}
            onClick={guardNoProject}
            className={({ isActive }) => projectSubClass(isActive && !isQuestionCreate)}
          >
            질문 목록
          </NavLink>
          <NavLink end to={questionCreatePath} onClick={guardNoProject} className={({ isActive }) => projectSubClass(isActive)}>
            질문 등록
          </NavLink>
        </SubMenu>
      </div>
      <div className={styles.menuGroup}>
        <NavLink end to="/notifications" className={({ isActive }) => headerClass(isActive)}>
          {({ isActive }) => (
            <>
              <MenuLabel label="알림 센터" isActive={isActive} />
              {/* 안 읽은 알림이 있을 때만 개수와 빨간 점 표시 (다 읽으면 숨김) */}
              {!isActive && unreadCount > 0 && (
                <span className={styles.badge} aria-label={`안 읽은 알림 ${unreadCount}개`}>
                  +{unreadCount > 99 ? '99' : unreadCount} <span className={styles.redDot} />
                </span>
              )}
            </>
          )}
        </NavLink>
      </div>
      <div className={styles.menuGroup}>
        <NavLink end to="/mypage" className={({ isActive }) => headerClass(isActive)}>
          {({ isActive }) => <MenuLabel label="설정" isActive={isActive} />}
        </NavLink>
      </div>
    </aside>
  );
};

export default Sidebar;
