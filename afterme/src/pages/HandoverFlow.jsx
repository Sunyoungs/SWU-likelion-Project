import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HandoverCreate from './HandoverCreate';
import HandoverGenerating from './HandoverGenerating';
import HandoverDraft from './HandoverDraft';
import { ApiError, createHandoverApi } from '../api/handoverCreateApi';

const DRAFT_SECTIONS = 6;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PUBLISH_ERROR = {
  400: '후임자 이름과 이메일을 다시 확인해 주세요.',
  401: '로그인이 만료되었어요. 다시 로그인해 주세요.',
  403: '이 인수인계서의 전임자만 후임자를 등록할 수 있어요.',
  404: '인수인계서를 찾을 수 없어요.',
  409: '현재 상태와 충돌해서 처리하지 못했어요. 새로고침 후 다시 시도해 주세요.',
};

// organizationId: 없으면 HandoverCreate가 GET /users/me/organizations 로 찾아요.
// 전임자는 요청자로 서버가 자동 등록해서 멤버 ID는 넘기지 않아요.
export default function HandoverFlow({
  organizationId,
  accessToken,
  onPublished,
  onSaveDraft,
}) {
  const api = useMemo(() => createHandoverApi(accessToken), [accessToken]);

  const [phase, setPhase] = useState('form');
  const [project, setProject] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [aiDraft, setAiDraft] = useState(null);
  const [docMeta, setDocMetaState] = useState({ documentId: null, versionId: null });
  const docMetaRef = useRef(docMeta);
  const setDocMeta = useCallback((next) => {
    docMetaRef.current = next;
    setDocMetaState(next);
  }, []);
  const [progress, setProgress] = useState({ done: 0, drafted: 0 });
  const [genError, setGenError] = useState(false);

  const alive = useRef(true);
  const invited = useRef(new Map());
  const uploadedHere = useRef(new Set());
  const published = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const generate = useCallback(async (proj, snap) => {
    setGenError(false);
    setProgress({ done: 0, drafted: 0 });
    setPhase('generating');

    const updateProgress = (p) => {
      if (alive.current) setProgress((prev) => ({ ...prev, ...p }));
    };

    try {
      const projectId = proj.projectId ?? proj.id;
      let taskId = snap?.tasks?.[0]?.taskId;
      if (!taskId) {
        const tasks = await api.getTasks(projectId);
        taskId = tasks[0]?.taskId ?? tasks[0]?.id;
      }

      updateProgress({ done: 1 });
      const generated = await api.generateDocument(projectId, taskId);
      updateProgress({ done: 2 });

      for (let i = 1; i <= DRAFT_SECTIONS; i += 1) {
        await wait(120);
        updateProgress({ drafted: i });
      }
      updateProgress({ done: 3 });

      // 작업 결과의 documentVersionId로 초안을 조회해 documentId·revision·섹션을 받아요.
      const { versionId } = generated;
      if (!versionId) throw new Error('초안 버전을 찾지 못했어요.');
      const res = await api.getDraft(projectId, taskId, versionId);
      const meta = {
        documentId: res.documentId,
        versionId: res.versionId,
        taskId,
        revision: res.revision, // 수정·공개 때 expectedVersion
        title: res.title || proj.title || '',
        sections: res.sections, // 수정 때 전체를 다시 보내야 해요 (빠지면 삭제)
      };

      if (!alive.current) return;
      setDocMeta(meta);
      setAiDraft(res.draft);
      updateProgress({ done: 4 });
      await wait(300);
      if (alive.current) setPhase('draft');
    } catch {
      if (alive.current) setGenError(true);
    }
  }, [api, setDocMeta]);

  const handleCreated = (data, snap) => {
    setSnapshot(snap);
    Object.entries(snap?.invitedCodes ?? {}).forEach(([email, code]) => invited.current.set(email, code));

    if (project) {
      setPhase('draft');
      return;
    }
    setProject(data);
    generate(data, snap);
  };

  const successors = (snapshot?.successors ?? [])
    .filter((s) => s.email.trim())
    .map((s) => ({ email: s.email.trim(), name: s.name.trim() }));

  /* 초안 화면(5. 참고 자료)에서 새로 추가한 파일을 첫 번째 업무에 업로드하고, 올린 첨부 id를 돌려줘요. */
  const uploadNewFiles = async (projectId, files) => {
    const taskId = snapshot?.tasks?.[0]?.taskId;
    if (!taskId) return [];
    const uploaded = snapshot?.uploadedFiles ?? uploadedHere.current;
    const ids = [];
    for (const f of files ?? []) {
      if (uploaded.has(f)) continue;
      const res = await api.uploadAttachment(projectId, taskId, f);
      uploaded.add(f);
      if (res?.id) ids.push(res.id);
    }
    return ids;
  };

  const saveDraft = async (values, files) => {
    const projectId = project.projectId ?? project.id;
    const newAttachmentIds = await uploadNewFiles(projectId, files);
    // 이미 공개한 버전은 수정 요청을 다시 보내지 않아요. (공개 후 수정은 새 버전으로 만들어야 해요)
    // PATCH .../documents/{documentId}/versions/{versionId} 는 마지막으로 받은 revision을 보내야 해요(다르면 409).
    const meta = docMetaRef.current;
    if (meta.documentId && meta.versionId && !published.current) {
      const saved = await api.saveDraft(projectId, meta.documentId, meta.versionId, {
        expectedVersion: meta.revision,
        title: meta.title || project.title || '인수인계서',
        values,
        prevSections: meta.sections,
        extraAttachmentIds: newAttachmentIds,
      });
      setDocMeta({ ...meta, revision: saved.revision, sections: saved.sections });
    }
    await onSaveDraft?.(projectId, values, files);
  };

  const publish = async (values, files) => {
    const projectId = project.projectId ?? project.id;

    try {
      await saveDraft(values, files);
      const pending = successors.filter((s) => !invited.current.has(s.email));
      if (pending.length > 0) {
        await api.createInvitations(
          projectId,
          pending,
          (email, code) => invited.current.set(email, code),
          project.roleName
        );
      }

      // expectedVersion: 초안의 revision (바로 위 저장으로 갱신된 값)
      const meta = docMetaRef.current;
      if (meta.documentId && meta.versionId && !published.current) {
        await api.publishDocumentVersion(projectId, meta.documentId, meta.versionId, meta.revision);
        published.current = true;
      }
    } catch (err) {
      if (err instanceof ApiError) {
        throw new Error(PUBLISH_ERROR[err.status] ?? err.message ?? '공개하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      throw new Error('네트워크 연결을 확인한 뒤 다시 시도해 주세요.');
    }

    onPublished?.(
      project,
      successors.map((s) => ({ ...s, code: invited.current.get(s.email) }))
    );
  };

  return (
    <>
      <div hidden={phase !== 'form'}>
        <HandoverCreate
          organizationId={organizationId}
          accessToken={accessToken}
          createdProject={project}
          onCreated={handleCreated}
        />
      </div>

      {phase === 'generating' && (
        <HandoverGenerating
          progress={progress}
          interviewCount={snapshot.answeredCount}
          fileCount={snapshot.files.length}
          total={DRAFT_SECTIONS}
          error={genError}
          onRetry={() => generate(project, snapshot)}
        />
      )}

      {snapshot && aiDraft && (
        <div hidden={phase !== 'draft'}>
          <HandoverDraft
            snapshot={snapshot}
            aiDraft={aiDraft}
            successors={successors}
            onBack={() => setPhase('form')}
            onSave={saveDraft}
            onPublish={publish}
          />
        </div>
      )}
    </>
  );
}
