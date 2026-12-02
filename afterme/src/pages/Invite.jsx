import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import styles from './Invite.module.css';
import airplaneImg from '../assets/images/login-airplane.svg';
import mainlogo from '../assets/images/Main_black_logo.svg';

import { verifyInvitation, joinInvitation } from '../api/invitation';
import { clearTokens } from '../api/auth';
import { inviteErrorMessage, isEmailMismatch, readPendingInvite, savePendingInvite } from '../utils/inviteFlow';

const MIN_CODE_LENGTH = 6; // 이 길이부터 자동 조회
const GUIDE_TEXT = '초대 코드를 입력해 주세요.';

const hasToken = () => Boolean(localStorage.getItem('accessToken'));

export default function Invite() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // 메일 속 참여 링크(/invite?code=...)로 들어오면 코드를 채워요.
  // 링크가 없고 로그인하고 돌아왔으면 로그인 전에 입력해 둔 코드를 다시 채워요.
  const [code, setCode] = useState(
    () => searchParams.get('code')?.trim() || (hasToken() ? readPendingInvite() : '')
  );
  const [loggedIn] = useState(hasToken);
  const [invite, setInvite] = useState(null); // 확인된 초대 정보 { organizationId, projectId, projectTitle, roleName }
  const [error, setError] = useState(''); // 값이 있으면 에러 상태: 핑크 안내문 + 핑크 버튼
  const [isLooking, setIsLooking] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  // 로그인 계정 이메일 ≠ 초대받은 이메일 → '다른 계정으로 로그인' 버튼을 보여 줘요
  const [mismatch, setMismatch] = useState(false);

  const trimmed = code.trim();

  // 초대 코드 화면은 누구나 들어올 수 있어요.
  // 참여(join)·코드 확인(verify)은 로그인이 필요해서, 그때만 로그인 화면으로 보내고
  // 입력한 코드를 기억해 두었다가 로그인 후 이 화면으로 돌아오면 다시 채워요.
  const goLogin = useCallback((pendingCode) => {
    savePendingInvite(pendingCode);
    clearTokens();
    navigate('/login', { state: { from: '/invite' } });
  }, [navigate]);

  // 로그인하고 돌아와 코드를 다시 채웠으면 기억해 둔 값은 지워요
  useEffect(() => {
    if (loggedIn) savePendingInvite('');
  }, [loggedIn]);

  // 입력이 멈추면(0.4초) 자동으로 코드 확인 → 초대받은 조직 표시
  useEffect(() => {
    // 로그인 전에는 확인 API를 부르지 않아요 (로그인이 필요한 API)
    if (!loggedIn || trimmed.length < MIN_CODE_LENGTH) return undefined;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsLooking(true);
      try {
        const result = await verifyInvitation(trimmed);
        if (cancelled) return;
        setInvite(result);
        setError('');
      } catch (err) {
        if (cancelled) return;
        if (err.response?.status === 401) {
          goLogin(trimmed);
          return;
        }
        setInvite(null);
        setMismatch(isEmailMismatch(err));
        setError(inviteErrorMessage(err, 'verify'));
      } finally {
        if (!cancelled) setIsLooking(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, loggedIn, goLogin]);

  const handleChange = (e) => {
    setCode(e.target.value);
    setInvite(null);
    setMismatch(false);
    setError(''); // 다시 입력하면 에러 해제
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isJoining || isLooking) return;

    if (!trimmed) {
      setError(GUIDE_TEXT);
      return;
    }

    // 로그인 전이면 코드를 기억해 두고 로그인 화면으로 (로그인 후 이 화면으로 돌아와요)
    if (!loggedIn) {
      goLogin(trimmed);
      return;
    }

    // join 요청에서 서버가 코드를 다시 검증하므로 바로 참여 요청
    setIsJoining(true);
    try {
      await joinInvitation(trimmed);
      // 참여하면 인수인계 목록으로 (뒤로 가기로 초대 코드 화면에 돌아오지 않게 replace)
      navigate('/handovers', { replace: true });
    } catch (err) {
      if (err.response?.status === 401) {
        goLogin(trimmed);
        return;
      }
      setMismatch(isEmailMismatch(err));
      setError(inviteErrorMessage(err, 'join'));
    } finally {
      setIsJoining(false);
    }
  };

  const hasError = Boolean(error);
  const isBusy = isLooking || isJoining;

  return (
    <main className={styles.page}>
      {/* stage: 카드와 종이비행기를 한 덩어리로 묶어, 화면 너비와 상관없이 피그마와 같은 위치 관계 유지 */}
      <div className={styles.stage}>
        <div className={styles.plane} aria-hidden="true">
          <img src={airplaneImg} alt="" />
        </div>

        <section className={styles.card} aria-labelledby="invite-title">
          <h1 id="invite-title" className={styles.srOnly}>
            초대 코드로 시작
          </h1>

          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            <div className={styles.content}>
              <div className={styles.brand}>
                <div className={styles.logo}>
                  <img src={mainlogo} alt="After.me" />
                </div>
                <p className={styles.service}>AI 인수인계 보조 서비스</p>
              </div>

              <div className={styles.body}>
                <p
                  className={`${styles.guide} ${hasError ? styles.guideError : ''}`}
                  role={hasError ? 'alert' : undefined}
                >
                  {error || GUIDE_TEXT}
                </p>

                <div className={styles.fields}>
                  <div className={styles.field}>
                    <label htmlFor="invite-code" className={styles.label}>
                      초대 코드
                    </label>
                    <input
                      id="invite-code"
                      name="code"
                      type="text"
                      className={styles.input}
                      value={code}
                      onChange={handleChange}
                      placeholder="LNK-00-0000"
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={hasError}
                      disabled={isJoining}
                    />
                  </div>

                  <div className={styles.org} aria-live="polite">
                    <p className={styles.orgLabel}>초대받은 조직</p>
                    {invite ? (
                      <div className={styles.orgInfo}>
                        {/* verify 응답: { organizationId, organizationName, projectId, projectTitle, roleName }
                            조직명이 등록되지 않은 프로젝트는 organizationName이 null → 프로젝트 제목으로 대신 표시 */}
                        <p className={styles.orgName}>{invite.organizationName || invite.projectTitle}</p>
                        {invite.roleName && (
                          <p className={styles.orgRole}>역할 : {invite.roleName}</p>
                        )}
                      </div>
                    ) : (
                      <div className={styles.orgEmpty}>
                        {isLooking && <span className={styles.orgLoading}>조회 중…</span>}
                        {!loggedIn && (
                          <span className={styles.orgLoading}>로그인하면 초대받은 조직을 확인할 수 있어요.</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="submit"
              className={`${styles.submit} ${isJoining ? styles.loading : ''} ${hasError ? styles.submitError : ''}`}
              disabled={isBusy}
              aria-busy={isBusy || undefined}
            >
              {loggedIn ? '참여하고 시작하기' : '로그인하고 참여하기'}
            </button>
            {loggedIn && mismatch && (
              <p className={styles.loginHint}>
                {/* 로그아웃 후 코드를 기억한 채 로그인 화면으로 */}
                <button type="button" className={styles.switchAccount} onClick={() => goLogin(trimmed)}>
                  다른 계정으로 로그인
                </button>
              </p>
            )}
            {!loggedIn && (
              <p className={styles.loginHint}>
                계정이 없나요? <Link to="/join" state={{ from: '/invite' }} onClick={() => savePendingInvite(trimmed)}>초대받은 이메일로 회원가입</Link>
              </p>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}
