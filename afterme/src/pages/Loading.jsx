import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import styles from './Loading.module.css';
import airplaneImg from '../assets/images/login-airplane.svg';
import helloImg from '../assets/images/loading-hello.svg';

/**
 * 로딩 화면 (피그마 'loding' 530:7981)
 * - 페이지로 라우팅하거나, 데이터 불러오는 동안 조건부로 렌더링해서 사용
 *   예) if (isLoading) return <Loading />;
 */
export default function Loading({ label = '불러오는 중입니다' }) {
  return (
    <main className={styles.page} role="status" aria-live="polite">
      {/* stage: Hello 박스(234 x 149)를 화면 중앙에 두고, 종이비행기를 같은 기준으로 배치 */}
      <div className={styles.stage}>
        <div className={styles.plane} aria-hidden="true">
          <img src={airplaneImg} alt="" />
        </div>

        <img className={styles.hello} src={helloImg} alt="" width="234" height="149" />
        <span className={styles.srOnly}>{label}</span>
      </div>
    </main>
  );
}

export const LOGIN_LOADING_MS = 3000;

/**
 * 로그인 완료 후 로딩 화면 (/loading 라우트)
 * - 로그인 화면이 navigate('/loading', { state: { next } })로 보내요.
 * - 3초 동안 로딩 화면을 보여 주고 next(기본: 인수인계 목록)로 이동해요.
 *   초대 코드로 로그인한 경우 next는 '/invite' → 기억해 둔 코드로 참여를 마저 해요.
 * - 뒤로 가기로 로딩 화면에 다시 오지 않도록 replace로 이동해요.
 */
export function LoginLoading() {
  const navigate = useNavigate();
  const location = useLocation();
  const next = location.state?.next ?? '/handovers';

  useEffect(() => {
    const timer = setTimeout(() => navigate(next, { replace: true }), LOGIN_LOADING_MS);
    return () => clearTimeout(timer);
  }, [navigate, next]);

  return <Loading label="로그인 중입니다" />;
}
