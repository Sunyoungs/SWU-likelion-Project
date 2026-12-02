// 인수인계서 버전 태그 (버전 확인 화면 · 열람 화면 공통)
// - 가장 최신 버전: '최신'
// - 처음 공개 승인한 버전(v1.0): '공개 승인'
// - 그 사이 버전: 태그 없음
// versions: [{ versionId, versionNo, status }] (순서 상관없음)
export const VERSION_BADGE = {
  LATEST: { key: 'latest', label: '최신' },
  PUBLISHED: { key: 'published', label: '공개 승인' },
};

export const getVersionBadge = (versionId, versions = []) => {
  if (versionId == null || versions.length === 0) return null;
  const sorted = [...versions].sort((a, b) => (b.versionNo ?? 0) - (a.versionNo ?? 0)); // 최신이 앞
  const latestId = sorted[0]?.versionId;
  const firstPublishedId = [...sorted].reverse().find((v) => v.status === 'PUBLISHED')?.versionId;
  if (String(versionId) === String(latestId)) return VERSION_BADGE.LATEST;
  if (String(versionId) === String(firstPublishedId)) return VERSION_BADGE.PUBLISHED;
  return null;
};
