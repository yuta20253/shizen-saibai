/** 長辺の上限。判定に使う gpt-4o は、これより大きい画像を縮めてから見る */
const MAX_SIDE = 2048;
const JPEG_QUALITY = 0.85;
/** API が受け付ける大きさと形式 */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const UPLOADABLE_TYPES = ['image/jpeg', 'image/png'];

/** ブラウザで開けず、そのまま送ることもできない画像 */
export class UnsupportedImageError extends Error {}

const toJpeg = async (file: File): Promise<Blob> => {
  // 写真の向き（EXIF）は、ここで画素に反映される
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas を使えません');
    // JPEG は透明を持てないので、PNG の透明な部分が黒くならないようにする
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error('JPEG に変換できません'))),
        'image/jpeg',
        JPEG_QUALITY
      )
    );
  } finally {
    bitmap.close();
  }
};

/**
 * 送る前に、写真を小さな JPEG に作り直す。スマホの写真は API の上限（5MB）を超えやすいため。
 * 作り直すと、写真に入っている撮影場所などの情報も消える。
 */
export const resizeImage = async (file: File): Promise<File> => {
  try {
    return new File([await toJpeg(file)], 'photo.jpg', { type: 'image/jpeg' });
  } catch (error) {
    // 縮小できなくても、そのまま送れる画像なら送る
    if (UPLOADABLE_TYPES.includes(file.type) && file.size <= MAX_UPLOAD_BYTES) return file;
    console.error('画像を縮小できません', error);
    throw new UnsupportedImageError();
  }
};
