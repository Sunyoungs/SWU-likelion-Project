import axiosClient from './axiosClient';

// 인수인계(프로젝트) 상세에서 여러 화면이 함께 쓰는 정보: 내 역할, 팀 이름, 참여자 이름
// GET /handovers/{projectId}
// 응답: { title, roleName, myRoles: ['PREDECESSOR' | 'SUCCESSOR'], participants: [{ memberId, name, role }], ... }
// 반환: { role: 'predecessor' | 'successor' | null, teamName, names: { predecessor, successor } }

const ROLE = { PREDECESSOR: 'predecessor', SUCCESSOR: 'successor' };

// 팀(소속) 이름: 인수인계 생성 때 affiliationName으로 보낸다(HandoverCreate).
// 예전에 만든 인수인계는 '소속 직책'을 합쳐 roleName에 저장했으므로('홍보팀 팀장') 그때는 roleName 앞 단어를 쓴다.
export const toTeamName = (raw) =>
  (raw?.affiliationName ?? '').trim() || (raw?.roleName ?? '').trim().split(/\s+/)[0];

export async function getProjectInfo(projectId) {
  const raw = await axiosClient.get(`/handovers/${projectId}`, { skipErrorAlert: true });
  const myRoles = raw.myRoles ?? [];
  // 전임자이면서 후임자인 경우는 전임자 화면을 우선한다
  const role = myRoles.includes('PREDECESSOR') ? 'predecessor' : myRoles.includes('SUCCESSOR') ? 'successor' : null;
  // 후임자 역할도 있는지 (전임자이면서 후임자인 사람도 질문 등록은 할 수 있게)
  const isSuccessor = myRoles.includes('SUCCESSOR');
  const names = {};
  (raw.participants ?? []).forEach((p) => {
    const key = ROLE[p.role];
    if (key && !names[key]) names[key] = p.name;
  });
  return { role, isSuccessor, teamName: toTeamName(raw), names };
}
