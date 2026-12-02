// 클립보드 복사. clipboard API를 쓸 수 없는 환경(http 등)에서는 textarea로 대신 복사해요.
export const copyText = async (text) => {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
};
