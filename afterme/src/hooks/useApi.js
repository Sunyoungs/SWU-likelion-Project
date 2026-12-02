import { useCallback, useEffect, useRef, useState } from 'react';

// fetcher: Promise를 반환하는 API 함수. deps가 바뀌거나 reload()를 부르면 다시 호출한다.
// 예) const { data, loading, error, reload } = useApi(() => getQuizList(projectId), [projectId]);
// - reload(): 데이터를 비우고 로딩 화면부터 다시 보여 준다 (오류 후 다시 시도)
// - refresh(): 지금 데이터를 화면에 둔 채 조용히 다시 받는다 (등록·수정 직후 갱신)
export function useApi(fetcher, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [attempt, setAttempt] = useState(0);
  const quietRef = useRef(false);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const refresh = useCallback(() => {
    quietRef.current = true;
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const quiet = quietRef.current;
    quietRef.current = false;
    if (!quiet) setState({ data: null, error: null, loading: true });
    fetcher()
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      // 조용히 다시 받다 실패하면 보던 데이터는 그대로 두고 오류만 알린다
      .catch((error) => !cancelled && setState((prev) => ({ data: quiet ? prev.data : null, error, loading: false })));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  return { ...state, reload, refresh };
}
