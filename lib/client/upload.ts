import { getAccessToken, type SessionKind } from '@/lib/client/auth-session';

// A file upload that reports its progress (fetch can't): an XMLHttpRequest with the session's token,
// as authFetch would send it. Used by the admin's product pictures (components/admin/product-images.tsx).

export interface UploadResult {
  status: number;
  /** The parsed JSON answer, or null when there was none. */
  data: unknown;
}

export async function uploadWithProgress(kind: SessionKind, url: string, body: FormData, onProgress: (fraction: number) => void): Promise<UploadResult> {
  const token = await getAccessToken(kind);
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.setRequestHeader('Accept', 'application/json');
    if (token) request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      let data: unknown = null;
      try {
        data = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        data = null;
      }
      onProgress(1);
      resolve({ status: request.status, data });
    };
    request.onerror = () => reject(new TypeError('The upload could not reach the server.'));
    request.onabort = () => reject(new TypeError('The upload was stopped.'));
    request.send(body);
  });
}
