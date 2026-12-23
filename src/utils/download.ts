function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

function withTimestamp(base: string): string {
  return `${String(base || '').trim() || 'file'}-${timestamp()}`;
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();

  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadTxt(content: string, base: string = 'file'): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  saveBlob(blob, `${withTimestamp(base)}.txt`);
}

export function downloadBinary(data: ArrayBuffer, name: string): void {
  saveBlob(new Blob([data], { type: 'application/octet-stream' }), name);
}

export type WellKnownDirectory =
  | 'desktop'
  | 'documents'
  | 'downloads'
  | 'music'
  | 'pictures'
  | 'videos';

export interface FilePickerType {
  description?: string;
  accept: Record<string, string[]>;
}

/** showSaveFilePicker 的签名（TS 的 lib.dom 还没收这个 API，这里只声明用得到的部分） */
type SaveFilePicker = (options?: {
  id?: string;
  suggestedName?: string;
  startIn?: FileSystemHandle | WellKnownDirectory;
  types?: FilePickerType[];
}) => Promise<FileSystemFileHandle>;

export interface SaveAsOptions {
  id?: string;
  suggestedName: string;
  startIn?: FileSystemHandle | WellKnownDirectory;
  types?: FilePickerType[];
}

export interface SaveAsResult {
  handle: FileSystemFileHandle | null;
  canceled: boolean;
  error: string;
}

/** 去掉末尾的扩展名 */
function withoutExtension(name: string): string {
  return name.replace(/\.[^./\\]+$/, '') || name;
}

/** 把内容写进文件句柄（必要时浏览器会弹一次授权） */
async function writeFile(handle: FileSystemFileHandle, content: string | ArrayBuffer): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

async function saveAs(
  content: string | ArrayBuffer,
  options: SaveAsOptions,
  fallback: () => void,
): Promise<SaveAsResult> {
  const pickSave = (window as any).showSaveFilePicker as SaveFilePicker | undefined;

  if (typeof pickSave !== 'function') {
    fallback();
    return { handle: null, canceled: false, error: '' };
  }

  try {
    const handle = await pickSave({
      id: options.id,
      suggestedName: options.suggestedName,
      startIn: options.startIn,
      types: options.types,
    });
    await writeFile(handle, content);
    return { handle, canceled: false, error: '' };
  } catch (error) {
    // 用户取消不算失败
    if ((error as Error)?.name === 'AbortError') return { handle: null, canceled: true, error: '' };
    return { handle: null, canceled: false, error: (error as Error).message };
  }
}

/** 另存为 */
export function saveAsText(content: string, options: SaveAsOptions): Promise<SaveAsResult> {
  return saveAs(content, options, () => downloadTxt(content, withoutExtension(options.suggestedName)));
}

/** 另存为二进制文件 */
export function saveAsBinary(content: ArrayBuffer, options: SaveAsOptions): Promise<SaveAsResult> {
  return saveAs(content, options, () => downloadBinary(content, options.suggestedName));
}

/** 画布转 Blob（默认 PNG） */
export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality)
  })
}

export async function downloadCanvas(canvas: HTMLCanvasElement, base: string): Promise<void> {
  const blob = await canvasToBlob(canvas)
  if (!blob) throw new Error('无法生成图片')
  saveBlob(blob, `${withTimestamp(base)}.png`)
}
