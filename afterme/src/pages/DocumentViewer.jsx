import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Button from '../components/Button';
import Tag from '../components/Tag';
import Modal, { modalStyles } from '../components/Modal';
import SearchImg from '../assets/images/document_search.svg';
import WarningImg from '../assets/images/document_warning.svg';
import FileImg from '../assets/images/document_file.svg';
import DocumentFileImg from '../assets/images/document_fileDocument.svg';
import { isImageFile } from '../utils/fileType';
import DownloadImg from '../assets/images/document_download.svg';
import DeleteImg from '../assets/images/document_delete.svg';
import ExternalImg from '../assets/images/document_external.svg';
import UploadImg from '../assets/images/document_upload.svg';
import InfoImg from '../assets/images/update_warning.svg';
import { fetchHandoverDetail, fetchDocumentView, fetchDocumentVersions, recordDocumentRead, openTaskAttachment, searchDocument, uploadTaskAttachment, createRevisionDraft, updateDocumentDraft, publishDocumentVersion } from '../api/handoverApi';
import { ROLE } from '../utils/handoverFormat';
import styles from './DocumentViewer.module.css';
import { getVersionBadge } from '../utils/versionBadge';

const SEARCH_FILTERS = [
  { key: 'ALL', label: '전체' },
  { key: 'BODY', label: '본문' },
  { key: 'FILE', label: '첨부 파일' },
  { key: 'QNA', label: 'Q&A' },
];

const MAX_FILE_SIZE = 10 * 1024 * 1024; 
const ALLOWED_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'xlsx', 'xls', 'docx', 'doc', 'pptx', 'hwp', 'txt'];

const formatFileSize = (bytes = 0) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.round(bytes / 1024))}KB`;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const Highlight = ({ text, keyword, markClassName = styles.mark }) => {
  if (!keyword) return text;
  const parts = String(text).split(new RegExp(`(${escapeRegExp(keyword)})`, 'gi'));
  return parts.map((part, i) =>
    part.toLowerCase() === keyword.toLowerCase() ? (
      <mark key={i} className={markClassName}>
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
};

const makeSnippet = (text, keyword, radius = 40) => {
  const value = String(text);
  const idx = value.toLowerCase().indexOf(keyword.toLowerCase());
  if (idx < 0 || value.length <= radius * 2) return value;
  const start = Math.max(0, idx - radius);
  const end = Math.min(value.length, idx + keyword.length + radius);
  return `${start > 0 ? '… ' : ''}${value.slice(start, end)}${end < value.length ? ' …' : ''}`;
};

// 버전 라벨: 'v1.0' → 'v1.1' → 'v1.2' … (서버 versionNo 1, 2, 3 을 1.n으로 바꿔 보여 줘요)
const parseLabel = (label) => {
  const m = /v?(\d+)(?:\.(\d+))?/.exec(label || '');
  return m ? [Number(m[1]), m[2] != null ? Number(m[2]) : null] : null;
};
const nextVersionLabel = (labels) => {
  const parsed = labels
    .map(parseLabel)
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0));
  const last = parsed[parsed.length - 1];
  if (!last) return '새 버전';
  return last[1] == null ? `v${last[0] + 1}` : `v${last[0]}.${last[1] + 1}`;
};

// 참고 자료 섹션(서버 type REFERENCES, 목업 key 'references')이나 첨부가 있는 섹션에 파일 영역을 보여 준다
const isFileSection = (section) =>
  section.type === 'REFERENCES' || section.key === 'references' || section.attachments.length > 0;

// 수정 여부 판단: 본문과 함께 첨부 목록(삭제 여부)도 비교한다
const serializeSections = (sections) =>
  JSON.stringify(
    sections.map((s) => [
      s.fields.map((f) => f.values.map((v) => v.trim())),
      s.attachments.map((a) => a.attachmentId),
    ])
  );

const Field = ({ field, editable, keyword, onChange, onAdd }) => {
  const labelId = `label-${field.key}`;
  const values = field.values.length ? field.values : [''];

  return (
    <div className={styles.field}>
      {/* 서버 섹션은 평문 하나라 라벨이 없다 (목업은 항목별 라벨이 있다) */}
      {field.label && (
        <p className={styles.fieldLabel} id={labelId}>
          {field.label}
        </p>
      )}
      <div className={styles.valueList}>
        {values.map((value, idx) => {
          if (editable) {
            const common = {
              className: `${styles.input} ${field.multiline ? styles.multiline : ''}`,
              value,
              placeholder: '입력해 주세요.',
              ...(field.label ? { 'aria-labelledby': labelId } : { 'aria-label': '섹션 내용' }),
              onChange: (e) => onChange(idx, e.target.value),
            };
            return field.multiline ? <textarea key={idx} {...common} /> : <input key={idx} {...common} />;
          }
          return (
            <div
              key={idx}
              className={`${styles.valueBox} ${field.multiline ? styles.multiline : ''} ${
                value ? '' : styles.emptyValue
              }`}
            >
              {value ? <Highlight text={value} keyword={keyword} /> : '작성된 내용이 없어요.'}
            </div>
          );
        })}
      </div>
      {editable && (
        <div className={styles.addRow}>
          <button
            type="button"
            className={`${styles.addBtn} ${field.multiline ? styles.addBtnMuted : ''}`}
            onClick={onAdd}
            disabled={field.multiline}
            aria-label={`${field.label || '내용'} 입력칸 추가`}
          >
            추가
          </button>
        </div>
      )}
    </div>
  );
};

function DocumentViewer() {
  const { projectId } = useParams();
  const [searchParams] = useSearchParams();
  const versionIdParam = searchParams.get('versionId');

  const navigate = useNavigate();
  const { state: locationState } = useLocation();
  const returnTo = locationState?.returnTo;
  const topicId = locationState?.topicId;
  const scrolledTopicRef = useRef(null);

  const [project, setProject] = useState(null);
  const [documentId, setDocumentId] = useState(null);
  const [taskId, setTaskId] = useState(null);
  const [version, setVersion] = useState(null);
  const [versions, setVersions] = useState([]); // 버전 이력 (태그 계산용)
  const [originalSections, setOriginalSections] = useState([]); 
  const [sections, setSections] = useState([]); 
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [activeKey, setActiveKey] = useState(null);
  const [flashKey, setFlashKey] = useState(null);

  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchFilter, setSearchFilter] = useState('ALL');
  const [pendingScrollKey, setPendingScrollKey] = useState(null);
  const searchSeqRef = useRef(0);

  const [pendingFiles, setPendingFiles] = useState([]);
  const [fileError, setFileError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const [updateModal, setUpdateModal] = useState(null);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState('');

  const sectionRefs = useRef({});
  const isPredecessor = project?.myRole === ROLE.PREDECESSOR;
  const isSearchMode = searching || searchResults !== null;

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError('');
      setSearchResults(null);
      setPendingFiles([]);
      setFileError('');
      try {
        // 전임자는 가장 최근 버전(공개 전 초안 포함)을, 후임자는 공개본을 열어요
        const detail = await fetchHandoverDetail(projectId);
        const view = await fetchDocumentView(projectId, versionIdParam, {
          preferLatest: detail.myRole === ROLE.PREDECESSOR,
        });
        if (cancelled) return;

        setProject(detail);
        if (!view) {
          setError('아직 공개된 인수인계서가 없어요.');
          return;
        }
        setDocumentId(view.documentId);
        setTaskId(view.taskId ?? null);
        setVersion(view.version);
        // 후임자는 공개된 버전만 볼 수 있어서, 공개된 버전 중에서 최신을 따져요
        const visible = detail.myRole === ROLE.SUCCESSOR
          ? (view.versions ?? []).filter((v) => v.status === 'PUBLISHED')
          : view.versions ?? [];
        setVersions(visible);
        setOriginalSections(view.version.sections);
        setSections(view.version.sections);
        setActiveKey(view.version.sections[0]?.key ?? null);
        if (detail.myRole === ROLE.SUCCESSOR) {
          recordDocumentRead(projectId, view.documentId, view.version.versionId).catch(() => {});
        }
      } catch (err) {
        if (cancelled) return;
        const status = err?.response?.status;
        setError(
          status === 403 || status === 404
            ? '아직 공개된 인수인계서가 없어요. 전임자가 공개 승인하면 열람할 수 있어요.'
            : '인수인계서를 불러오지 못했어요.'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId, versionIdParam, reloadKey]);

  const isDirty = useMemo(
    () =>
      pendingFiles.length > 0 || serializeSections(sections) !== serializeSections(originalSections),
    [sections, originalSections, pendingFiles]
  );

  const sectionKeys = sections.map((s) => s.key).join('|');
  useEffect(() => {
    if (!sectionKeys || isSearchMode) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveKey(visible[0].target.dataset.sectionKey);
      },
      { rootMargin: '-15% 0px -65% 0px', threshold: 0 }
    );
    Object.values(sectionRefs.current).forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [sectionKeys, isSearchMode]);

  const scrollToSection = useCallback((key) => {
    sectionRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveKey(key);
  }, []);

  const flashSection = useCallback((key) => {
    setFlashKey(key);
    setTimeout(() => setFlashKey((current) => (current === key ? null : current)), 1500);
  }, []);

  useEffect(() => {
    if (loading || isSearchMode || !topicId || scrolledTopicRef.current === topicId) return;
    // 화면 영역 하나에 서버 섹션 여러 개가 묶일 수 있어서(정기 업무 절차 = 절차 + 관련 시스템 도구) sectionIds로도 찾는다
    const targetKey = sectionRefs.current[topicId]
      ? topicId
      : sections.find((s) => s.sectionIds?.includes(String(topicId)))?.key;
    if (!targetKey || !sectionRefs.current[targetKey]) return;
    scrolledTopicRef.current = topicId;
    scrollToSection(targetKey);
    flashSection(targetKey);
  }, [loading, isSearchMode, topicId, sections, scrollToSection, flashSection]);

  useEffect(() => {
    if (!pendingScrollKey || isSearchMode) return;
    scrollToSection(pendingScrollKey);
    flashSection(pendingScrollKey);
    setPendingScrollKey(null);
  }, [pendingScrollKey, isSearchMode, scrollToSection, flashSection]);

  const closeSearch = () => {
    searchSeqRef.current += 1;
    setSearching(false);
    setSearchResults(null);
    setKeyword('');
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    const q = keywordInput.trim();
    if (!q) {
      closeSearch();
      return;
    }

    const seq = ++searchSeqRef.current;
    setKeyword(q);
    setSearchFilter('ALL');
    setSearching(true);
    try {
      const items = await searchDocument({ projectId, keyword: q, sections });
      if (seq === searchSeqRef.current) setSearchResults(items);
    } catch {
      if (seq === searchSeqRef.current) setSearchResults([]);
    } finally {
      if (seq === searchSeqRef.current) setSearching(false);
    }
  };

  const moveToResult = (item) => {
    if (item.type === 'QNA') {
      navigate(`/handovers/${projectId}/questions/${item.threadId}`);
      return;
    }
    setSearchResults(null);
    if (item.sectionKey) setPendingScrollKey(item.sectionKey);
  };

  const handleTocClick = (key) => {
    if (isSearchMode) {
      searchSeqRef.current += 1;
      setSearching(false);
      setSearchResults(null);
      setPendingScrollKey(key);
      return;
    }
    scrollToSection(key);
  };

  const resultCounts = useMemo(() => {
    const items = searchResults ?? [];
    return {
      ALL: items.length,
      BODY: items.filter((i) => i.type === 'BODY').length,
      FILE: items.filter((i) => i.type === 'FILE').length,
      QNA: items.filter((i) => i.type === 'QNA').length,
    };
  }, [searchResults]);

  const filteredResults = useMemo(
    () => (searchResults ?? []).filter((i) => searchFilter === 'ALL' || i.type === searchFilter),
    [searchResults, searchFilter]
  );

  const updateField = (sectionKey, fieldKey, updater) =>
    setSections((prev) =>
      prev.map((s) =>
        s.key !== sectionKey
          ? s
          : { ...s, fields: s.fields.map((f) => (f.key !== fieldKey ? f : updater(f))) }
      )
    );

  const changeFieldValue = (sectionKey, fieldKey, idx, value) =>
    updateField(sectionKey, fieldKey, (f) => {
      const values = f.values.length ? [...f.values] : [''];
      values[idx] = value;
      return { ...f, values };
    });

  const addFieldValue = (sectionKey, fieldKey) =>
    updateField(sectionKey, fieldKey, (f) => ({ ...f, values: [...f.values, ''] }));

  const addFiles = (fileList) => {
    const files = Array.from(fileList ?? []);
    if (!files.length) return;
    const accepted = [];
    const rejected = [];
    files.forEach((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!ALLOWED_EXTENSIONS.includes(ext)) rejected.push(`${file.name} (지원하지 않는 형식)`);
      else if (file.size > MAX_FILE_SIZE) rejected.push(`${file.name} (10MB 초과)`);
      else accepted.push({ id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`, file });
    });
    setPendingFiles((prev) => [...prev, ...accepted]);
    setFileError(rejected.length ? `첨부할 수 없는 파일: ${rejected.join(', ')}` : '');
  };

  const removePendingFile = (id) => setPendingFiles((prev) => prev.filter((p) => p.id !== id));

  // 기존 첨부 삭제 (전임자). 화면에서만 빼 두고, '확인 → 업데이트' 때 초안 수정(PATCH)의
  // attachmentIds에서 빠지면서 섹션 연결이 해제된다. 파일 자체는 지우지 않아 이전 공개 버전의 첨부는 그대로 남는다.
  const removeAttachment = (sectionKey, attachmentId) =>
    setSections((prev) =>
      prev.map((s) =>
        s.key !== sectionKey
          ? s
          : { ...s, attachments: s.attachments.filter((a) => a.attachmentId !== attachmentId) }
      )
    );

  const openFilePicker = () => fileInputRef.current?.click();

  const handleConfirm = async () => {
    // 공개 안 된 초안을 열었으면 수정이 없어도 업데이트(공개)할 수 있게 해요
    if (!isPredecessor || (!isDirty && version.status !== 'DRAFT')) {
      navigate('/handovers');
      return;
    }
    setUpdateError('');
    if (version.status === 'DRAFT') {
      setUpdateModal({ nextLabel: version.versionLabel });
      return;
    }
    let labels = [version.versionLabel];
    try {
      const list = await fetchDocumentVersions(projectId, documentId);
      labels = [...labels, ...list.map((v) => v.versionLabel)];
    } catch {
    }
    setUpdateModal({ nextLabel: nextVersionLabel(labels) });
  };

  const handleUpdate = async () => {
    if (updating) return;
    if (pendingFiles.length > 0 && !taskId) {
      setUpdateError('파일을 올릴 업무 정보를 찾지 못했어요. 새로고침 후 다시 시도해 주세요.');
      return;
    }

    setUpdating(true);
    setUpdateError('');
    try {
      const uploaded = [];
      for (const { file } of pendingFiles) {
        uploaded.push(await uploadTaskAttachment(projectId, taskId, file));
      }

      // 공개본을 고치면 새 초안을 만들고 그 초안을 수정한다. (새 초안은 섹션 id와 버전 번호가 다르다)
      let target = { versionId: version.versionId, resourceVersion: version.resourceVersion, sections: originalSections };
      if (version.status === 'PUBLISHED') {
        const created = await createRevisionDraft(projectId, documentId, version.versionId);
        target = { versionId: created.versionId, resourceVersion: created.resourceVersion, sections: created.sections };
      }
      const targetVersionId = target.versionId;

      // 바뀐 게 있을 때만 수정 요청 (수정 없이 남아 있던 초안을 공개만 할 수도 있어요)
      let expectedVersion = target.resourceVersion;
      if (isDirty) {
        const saved = await updateDocumentDraft(projectId, documentId, targetVersionId, {
          expectedVersion: target.resourceVersion,
          title: version.title,
          sections,
          baseSections: target.sections,
          newAttachmentIds: uploaded.map((a) => a.attachmentId),
        });
        expectedVersion = saved.resourceVersion ?? (target.resourceVersion ?? 0) + 1;
      }

      // 초안은 저장만 하면 공개본(이전 버전)이 그대로라, 다시 열거나 후임자가 열면 수정 전 내용이 보여요.
      // 저장한 초안을 바로 공개해서 수정 내용이 곧바로 반영되게 해요.
      await publishDocumentVersion(projectId, documentId, targetVersionId, expectedVersion);

      setUpdateModal(null);
      if (String(targetVersionId) !== String(version.versionId)) {
        navigate(`/handovers/${projectId}/documents?versionId=${targetVersionId}`, {
          state: locationState,
        });
      } else {
        setReloadKey((k) => k + 1);
      }
    } catch (err) {
      setUpdateError(
        err?.response?.status === 409
          ? '다른 곳에서 먼저 수정됐어요. 새로고침한 뒤 다시 시도해 주세요.'
          : err?.response?.data?.message || '업데이트하지 못했어요. 잠시 후 다시 시도해 주세요.'
      );
    } finally {
      setUpdating(false);
    }
  };

  const handleDownload = async (attachment) => {
    const attachmentTaskId = attachment.taskId ?? taskId;
    if (!attachmentTaskId) {
      alert('파일이 연결된 업무 정보를 찾지 못했어요. 새로고침 후 다시 시도해 주세요.');
      return;
    }
    try {
      await openTaskAttachment(projectId, attachmentTaskId, attachment);
    } catch (err) {
      alert(
        err?.response?.status === 404
          ? '파일을 찾을 수 없거나 내려받을 권한이 없어요.'
          : '파일을 내려받지 못했어요. 잠시 후 다시 시도해 주세요.'
      );
    }
  };

  const returnButton = returnTo && (
    <Button
      text="해설로 돌아가기"
      variant="primary"
      className={styles.returnBtn}
      onClick={() => navigate(returnTo.path, { state: returnTo.state })}
    />
  );

  if (loading || error || !version) {
    return (
      <div className={styles.messageWrap}>
        <p className={styles.message}>{loading ? '인수인계서를 불러오는 중...' : error}</p>
        {!loading && returnButton}
      </div>
    );
  }

  const title = project?.title ?? '';
  const isDraft = version.status === 'DRAFT';
  // 열려 있는 버전의 태그: 버전 확인 화면과 같은 규칙 (최신 / 처음 공개 승인 / 없음)
  // 이력을 못 불러왔으면 예전처럼 초안 · 공개 승인으로 보여 줘요
  const versionTag = versions.length > 0
    ? getVersionBadge(version.versionId, versions)
    : { key: isDraft ? 'draft' : 'published', label: isDraft ? '초안' : '공개 승인' };

  const searchPanel = (
    <div className={styles.results}>
      <h2 className={styles.resultsTitle}>검색 결과</h2>
      <p className={styles.resultsDesc}>
        '{keyword}' · {title} 안에서 {resultCounts.ALL}건을 찾았어요.
      </p>

      <div className={styles.resultFilters} role="group" aria-label="검색 결과 필터">
        {SEARCH_FILTERS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className={styles.resultFilterBtn}
            aria-pressed={searchFilter === key}
            onClick={() => setSearchFilter(key)}
          >
            <Tag
              text={`${label} ${resultCounts[key]}`}
              variant={searchFilter === key ? 'active' : 'inactive'}
              className={styles.resultFilterTag}
            />
          </button>
        ))}
      </div>

      {searching ? (
        <p className={styles.searching}>검색 중...</p>
      ) : filteredResults.length > 0 ? (
        <ul className={styles.resultList}>
          {filteredResults.map((item) => (
            <li key={item.id} className={styles.resultItem}>
              <div className={styles.resultBody}>
                <p className={styles.resultLocation}>{item.location}</p>
                <p className={styles.resultText}>
                  <Highlight
                    text={makeSnippet(item.text, keyword)}
                    keyword={keyword}
                    markClassName={styles.markStrong}
                  />
                </p>
              </div>
              <button type="button" className={styles.resultMove} onClick={() => moveToResult(item)}>
                해당 위치로 이동
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.noResult}>
          <p className={styles.noResultTitle}>검색 결과 없음</p>
          <p className={styles.noResultDesc}>
            '{keyword}'와 일치하는 내용이 없어요. 다른 키워드로 검색하거나 전임자에게 질문해 보세요.
          </p>
        </div>
      )}
    </div>
  );

  const renderFiles = (section) => {
    const showUpload = isPredecessor && isFileSection(section);
    const hasFiles = section.attachments.length > 0 || (showUpload && pendingFiles.length > 0);
    return (
      <>
        {showUpload && (
          <div
            className={`${styles.dropzone} ${dragOver ? styles.dropzoneActive : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <p className={styles.dropText}>
              <img src={UploadImg} alt="" width={22} height={22} />
              파일을 여기로 끌어오거나,
              <button type="button" className={styles.dropLink} onClick={openFilePicker}>
                파일을 선택
              </button>
              해 첨부하세요.
            </p>
            <p className={styles.dropHint}>최대 10MB까지 첨부 가능 (PDF, PNG, JPG, JPEG, GIF, xlsx 등)</p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              accept={ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(',')}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        )}
        {showUpload && fileError && (
          <p className={styles.fileError} role="alert">
            {fileError}
          </p>
        )}

        {hasFiles && (
          <ul className={styles.files}>
            {section.attachments.map((file) => (
              <li key={file.attachmentId} className={styles.file}>
                <span className={styles.fileIcon}>
                  <img src={isImageFile(file.fileName, file.contentType) ? FileImg : DocumentFileImg} alt="" width={20} height={20} />
                </span>
                <span className={styles.fileName}>
                  <Highlight text={file.fileName} keyword={keyword} />
                </span>
                <span className={styles.fileSize}>{formatFileSize(file.size)}</span>
                {/* 전임자(수정 가능 화면)는 삭제, 후임자는 다운로드 */}
                {isPredecessor ? (
                  <button
                    type="button"
                    className={styles.downloadBtn}
                    onClick={() => removeAttachment(section.key, file.attachmentId)}
                    aria-label={`${file.fileName} 삭제`}
                  >
                    <img src={DeleteImg} alt="" width={20} height={20} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.downloadBtn}
                    onClick={() => handleDownload(file)}
                    aria-label={`${file.fileName} 다운로드`}
                  >
                    <img src={DownloadImg} alt="" width={20} height={20} />
                  </button>
                )}
              </li>
            ))}
            {showUpload &&
              pendingFiles.map(({ id, file }) => (
                <li key={id} className={`${styles.file} ${styles.filePending}`}>
                  <span className={styles.fileIcon}>
                    <img src={isImageFile(file.name, file.type) ? FileImg : DocumentFileImg} alt="" width={20} height={20} />
                  </span>
                  <span className={styles.fileName}>{file.name}</span>
                  <span className={styles.fileSize}>{formatFileSize(file.size)}</span>
                  <span className={styles.newBadge}>새 파일</span>
                  <button
                    type="button"
                    className={styles.downloadBtn}
                    onClick={() => removePendingFile(id)}
                    aria-label={`${file.name} 첨부 취소`}
                  >
                    <img src={DeleteImg} alt="" width={20} height={20} />
                  </button>
                </li>
              ))}
          </ul>
        )}
        {/* 파일 추가는 위 업로드 구간(끌어오기 · '파일을 선택')으로만 해요 */}
      </>
    );
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{title} 인수인계서</h1>
        <p className={styles.subtitle}>
          {title} 인수인계서입니다. {isPredecessor ? '내용을 확인하고 수정해 보세요.' : '자료를 확인해 보세요.'}
        </p>
      </header>

      <div className={styles.layout}>
        <form className={styles.searchRow} onSubmit={handleSearch} role="search">
          <label className={styles.searchBox}>
            <img src={SearchImg} alt="" width={20} height={20} />
            <input
              className={styles.searchInput}
              value={keywordInput}
              onChange={(e) => {
                setKeywordInput(e.target.value);
                if (!e.target.value.trim()) closeSearch();
              }}
              placeholder="검색어를 입력해주세요."
              aria-label="인수인계서 검색"
            />
          </label>
        </form>

        <aside className={styles.aside}>
          <div className={styles.versionCard}>
            <div className={styles.versionTop}>
              <strong className={styles.versionLabel}>{version.versionLabel}</strong>
              {versionTag && (
                <span
                  className={`${styles.versionBadge} ${
                    versionTag.key === 'latest' ? styles.latestBadge : versionTag.key === 'draft' ? styles.draftBadge : ''
                  }`}
                >
                  {versionTag.label}
                </span>
              )}
            </div>
            <p className={styles.versionMeta}>작성자 {version.authorName || '-'}</p>
            {version.description && <p className={styles.versionDesc}>{version.description}</p>}
            <button
              type="button"
              className={styles.prevBtn}
              onClick={() =>
                navigate(`/handovers/${projectId}/documents/versions`, { state: locationState })
              }
            >
              이전 버전 확인하기 <img src={ExternalImg} alt="" width={10} height={10} />
            </button>
          </div>

          <nav aria-label="목차">
            <p className={styles.tocLabel}>목차</p>
            <ol className={styles.tocList}>
              {sections.map((s, i) => (
                <li key={s.key}>
                  <button
                    type="button"
                    className={`${styles.tocItem} ${activeKey === s.key ? styles.tocActive : ''}`}
                    aria-current={activeKey === s.key ? 'true' : undefined}
                    onClick={() => handleTocClick(s.key)}
                  >
                    {i + 1}. {s.title}
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          {returnButton}
        </aside>

        <div className={styles.content}>
          {isSearchMode ? (
            searchPanel
          ) : (
            <>
              {sections.map((section, i) => (
                <section
                  key={section.key}
                  id={`section-${section.key}`}
                  data-section-key={section.key}
                  ref={(el) => {
                    sectionRefs.current[section.key] = el;
                  }}
                  className={`${styles.section} ${flashKey === section.key ? styles.flash : ''}`}
                  aria-labelledby={`heading-${section.key}`}
                >
                  <div className={styles.sectionHead}>
                    <h2 className={styles.sectionTitle} id={`heading-${section.key}`}>
                      {i + 1}. <Highlight text={section.title} keyword={keyword} />
                    </h2>
                    {section.basis && <p className={styles.basis}>근거 : {section.basis}</p>}
                  </div>

                  {section.warning && (
                    <div className={styles.warning} role="note">
                      <img src={WarningImg} alt="" width={18} height={18} />
                      <span>{section.warning}</span>
                    </div>
                  )}

                  {section.fields.map((field) => (
                    <Field
                      key={field.key}
                      field={field}
                      editable={isPredecessor}
                      keyword={keyword}
                      onChange={(idx, value) => changeFieldValue(section.key, field.key, idx, value)}
                      onAdd={() => addFieldValue(section.key, field.key)}
                    />
                  ))}

                  {renderFiles(section)}
                </section>
              ))}

              <div className={styles.footer}>
                <Button text="확인" variant="white" className={styles.confirmBtn} onClick={handleConfirm} />
              </div>
            </>
          )}
        </div>
      </div>

      {updateModal && (
        <Modal
          onClose={updating ? undefined : () => setUpdateModal(null)}
          labelledBy="update-title"
          width={380}
        >
          <h2 id="update-title" className={modalStyles.title}>
            인수인계에 <span className={modalStyles.blueText}>수정 사항</span>이 있습니다.
            {'\n'}인수인계서를 <span className={modalStyles.greenText}>업데이트</span>하시겠습니까?
          </h2>
          <p className={modalStyles.desc}>
            <img src={InfoImg} alt="" width={14} height={14} />
            업데이트 시 {updateModal.nextLabel}로 저장됩니다.
          </p>
          {updating && (
            <p className={styles.updatingText} role="status">
              인수인계서를 업데이트하고 있어요...
            </p>
          )}
          {updateError && (
            <p className={modalStyles.error} role="alert">
              {updateError}
            </p>
          )}
          <div className={modalStyles.actions}>
            <Button
              text="취소"
              variant="white"
              className={modalStyles.cancelBtn}
              onClick={() => setUpdateModal(null)}
              disabled={updating}
            />
            <Button
              text={updating ? '업데이트 중...' : '업데이트 하기'}
              variant="primary"
              className={modalStyles.confirmBtn}
              onClick={handleUpdate}
              disabled={updating}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

export default DocumentViewer;