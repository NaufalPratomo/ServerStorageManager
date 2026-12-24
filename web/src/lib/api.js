export class ApiError extends Error {
  constructor(status, data, fallbackMessage) {
    const message =
      (data && typeof data === 'object' && data.error) ||
      fallbackMessage ||
      `Permintaan gagal (HTTP ${status})`;
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.requiresConfirm = Boolean(data?.requiresConfirm);
    this.reason = data?.reason || null;
    this.path = data?.path || '';
  }
}

async function parseResponseBody(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

async function request(url, options = {}) {
  const { json, headers, ...rest } = options;
  const finalHeaders = { ...(headers || {}) };
  let body = rest.body;

  if (json !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }

  let res;
  try {
    res = await fetch(url, { ...rest, headers: finalHeaders, body });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, { error: 'Tidak dapat terhubung ke server.' }, 'Tidak dapat terhubung ke server.');
  }

  const data = await parseResponseBody(res);
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

function buildQuery(params) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export function listDrives(refresh = false) {
  return request(`/api/drives${refresh ? '?refresh=1' : ''}`);
}

export function listFiles({ path, sort = 'name', dir = 'asc', showHidden = false }) {
  return request(
    `/api/files${buildQuery({
      path,
      sort,
      dir,
      showHidden: showHidden ? '1' : '0',
    })}`,
  );
}

export function getFileInfo(path) {
  return request(`/api/files/info${buildQuery({ path })}`);
}

export function createFolder({ parentPath, name, confirmSystem = false }) {
  return request('/api/files/folder', {
    method: 'POST',
    json: { parentPath, name, confirmSystem },
  });
}

/**
 * Uploads files with live progress tracking and abort handle using XMLHttpRequest.
 * Appends optional `relativePath` field BEFORE each `file` field to match server busboy queue.
 * @returns {{ promise: Promise<object>, abort: () => void }}
 */
export function uploadFilesWithProgress({
  targetPath,
  files,
  conflict = 'rename',
  confirmSystem = false,
  onProgress,
}) {
  const xhr = new XMLHttpRequest();
  const url = `/api/files/upload${buildQuery({
    targetPath,
    conflict,
    confirmSystem: confirmSystem ? '1' : '0',
  })}`;

  const promise = new Promise((resolve, reject) => {
    const formData = new FormData();
    for (const entry of files) {
      const file = entry instanceof File ? entry : entry.file;
      const relPath =
        entry instanceof File
          ? entry.webkitRelativePath || ''
          : entry.relativePath || file?.webkitRelativePath || '';
      if (relPath) {
        formData.append('relativePath', relPath);
      }
      formData.append('file', file, file.name);
    }

    xhr.open('POST', url, true);

    xhr.upload.onprogress = (evt) => {
      if (typeof onProgress !== 'function') return;
      const loaded = evt.loaded || 0;
      const total = evt.lengthComputable ? evt.total : 0;
      const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      onProgress({ loaded, total, percent });
    };

    xhr.onload = () => {
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = { error: xhr.responseText || `Upload gagal (HTTP ${xhr.status})` };
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        reject(new ApiError(xhr.status, data));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError(0, { error: 'Koneksi terputus saat mengunggah file.' }));
    };

    xhr.onabort = () => {
      const err = new Error('Upload dibatalkan.');
      err.name = 'AbortError';
      reject(err);
    };

    xhr.send(formData);
  });

  return {
    promise,
    abort: () => xhr.abort(),
  };
}

export function getDownloadUrl(path) {
  return `/api/files/download${buildQuery({ path })}`;
}

export function getPreviewUrl(path) {
  return `/api/files/preview${buildQuery({ path })}`;
}

function parseDownloadFilename(contentDisposition, fallback) {
  if (!contentDisposition) return fallback;
  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
  if (utfMatch) {
    try {
      return decodeURIComponent(utfMatch[1]);
    } catch {
      // fall through
    }
  }
  const asciiMatch = /filename="([^"]+)"/i.exec(contentDisposition);
  return asciiMatch ? asciiMatch[1] : fallback;
}

export async function downloadZip(paths) {
  const res = await fetch('/api/files/download-zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });

  if (!res.ok) {
    const data = await parseResponseBody(res);
    throw new ApiError(res.status, data);
  }

  const blob = await res.blob();
  const filename = parseDownloadFilename(
    res.headers.get('Content-Disposition'),
    paths.length === 1 ? 'download.zip' : 'arsip.zip',
  );
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return { filename, size: blob.size };
}

export function triggerSingleDownload(path) {
  const a = document.createElement('a');
  a.href = getDownloadUrl(path);
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function renameItem({ path, newName, confirmSystem = false }) {
  return request('/api/files/rename', {
    method: 'POST',
    json: { path, newName, confirmSystem },
  });
}

export function moveItems({ paths, destinationDir, conflict = 'rename', confirmSystem = false }) {
  return request('/api/files/move', {
    method: 'POST',
    json: { paths, destinationDir, conflict, confirmSystem },
  });
}

export function copyItems({ paths, destinationDir, conflict = 'rename', confirmSystem = false }) {
  return request('/api/files/copy', {
    method: 'POST',
    json: { paths, destinationDir, conflict, confirmSystem },
  });
}

export function deleteItems({ paths, permanent = false, confirmSystem = false }) {
  return request('/api/files/delete', {
    method: 'POST',
    json: { paths, permanent, confirmSystem },
  });
}

export function searchFiles({ root, q, maxResults = 200, showHidden = false, signal }) {
  return request(
    `/api/search${buildQuery({
      root,
      q,
      maxResults,
      showHidden: showHidden ? '1' : '0',
    })}`,
    { signal },
  );
}

export function listTrash() {
  return request('/api/trash');
}

export function restoreTrash(id) {
  return request('/api/trash/restore', {
    method: 'POST',
    json: { id },
  });
}

export function deleteTrashItem(id) {
  return request('/api/trash/delete', {
    method: 'POST',
    json: { id },
  });
}

export function emptyTrash() {
  return request('/api/trash/empty', {
    method: 'POST',
  });
}

export function listFavorites() {
  return request('/api/favorites');
}

export function addFavorite({ path, name, isDir = false }) {
  return request('/api/favorites', {
    method: 'POST',
    json: { path, name, isDir },
  });
}

export function removeFavorite(path) {
  return request(`/api/favorites${buildQuery({ path })}`, {
    method: 'DELETE',
  });
}

export function listRecent(limit = 50) {
  return request(`/api/recent${buildQuery({ limit })}`);
}

export function listActivity(limit = 100) {
  return request(`/api/activity${buildQuery({ limit })}`);
}

export function listJobs() {
  return request('/api/jobs');
}

export function getJob(id) {
  return request(`/api/jobs/${encodeURIComponent(id)}`);
}

export function cancelJob(id) {
  return request(`/api/jobs/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
  });
}
