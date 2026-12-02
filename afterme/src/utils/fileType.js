// 첨부 파일이 이미지인지 (아이콘 고르기용)
// 이름의 확장자를 먼저 보고, 확장자가 없으면 contentType(image/*)으로 판단한다.
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

export const isImageFile = (name = '', contentType = '') => {
  if (/\.[a-z0-9]+$/i.test(name)) return IMAGE_EXT.test(name);
  return contentType.startsWith('image/');
};
