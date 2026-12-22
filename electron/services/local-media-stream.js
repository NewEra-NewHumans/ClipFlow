'use strict';

const fs = require('fs');
const path = require('path');

const VIDEO_STREAM_EXTS = new Set([
    '.mp4', '.webm', '.mkv', '.avi', '.mov', '.flv', '.3gp', '.m4v', '.wmv', '.ts', '.mts', '.m2ts',
]);

const DEFAULT_OPEN_RANGE_WINDOW_BYTES = 16 * 1024 * 1024; // 16 MB window for open-ended video Range requests
const DEFAULT_STREAM_HIGH_WATER_MARK = 256 * 1024; // 256 KB buffer chunks

const _statCache = new Map();
const _statInflight = new Map();
let _activeReadStreams = 0;

function _pruneStatCache(maxEntries = 512) {
    while (_statCache.size > maxEntries) {
        const oldestKey = _statCache.keys().next().value;
        _statCache.delete(oldestKey);
    }
}

async function statMediaFileAsync(resolvedPath, opts = {}) {
    const ttlMs = Number.isFinite(opts.ttlMs) ? opts.ttlMs : 1500;
    const now = Date.now();
    if (ttlMs > 0) {
        const cached = _statCache.get(resolvedPath);
        if (cached && cached.expiresAt > now) {
            return cached.value;
        }
    }
    if (_statInflight.has(resolvedPath)) {
        return _statInflight.get(resolvedPath);
    }
    const pending = fs.promises.stat(resolvedPath).then((st) => {
        const value = {
            exists: true,
            isFile: st.isFile(),
            size: st.size,
            mtimeMs: st.mtimeMs,
        };
        if (ttlMs > 0) {
            _statCache.delete(resolvedPath);
            _statCache.set(resolvedPath, { value, expiresAt: Date.now() + ttlMs });
            _pruneStatCache();
        }
        return value;
    }).catch((err) => {
        if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
            return { exists: false, isFile: false, size: 0, mtimeMs: 0 };
        }
        throw err;
    }).finally(() => {
        _statInflight.delete(resolvedPath);
    });
    _statInflight.set(resolvedPath, pending);
    return pending;
}

function buildWeakEtag(statInfo) {
    const size = Number(statInfo?.size) || 0;
    const mtime = Math.round(Number(statInfo?.mtimeMs) || 0);
    return `W/"${size.toString(16)}-${mtime.toString(16)}"`;
}

function resolveMediaByteRange(rangeHeader, fileSize, opts = {}) {
    const size = Math.max(0, Number(fileSize) || 0);
    if (!rangeHeader || typeof rangeHeader !== 'string') {
        return {
            ok: true,
            status: 200,
            start: 0,
            end: Math.max(0, size - 1),
            contentLength: size,
        };
    }

    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (match[1] === '' && match[2] === '')) {
        return { ok: false, status: 416 };
    }

    if (size === 0) {
        return { ok: false, status: 416 };
    }

    let start = 0;
    let end = size - 1;
    const isOpenEnded = match[1] !== '' && match[2] === '';

    if (match[1] === '' && match[2] !== '') {
        const suffixLength = Math.min(size, parseInt(match[2], 10));
        if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
            return { ok: false, status: 416 };
        }
        start = Math.max(0, size - suffixLength);
    } else {
        start = parseInt(match[1] || '0', 10);
        if (match[2] !== '') {
            end = Math.min(end, parseInt(match[2], 10));
        } else if (isOpenEnded) {
            const ext = String(opts.ext || '').toLowerCase();
            const windowBytes = Number(opts.maxOpenRangeBytes) > 0
                ? Number(opts.maxOpenRangeBytes)
                : DEFAULT_OPEN_RANGE_WINDOW_BYTES;
            if (opts.chunkOpenVideoRanges !== false && VIDEO_STREAM_EXTS.has(ext) && size > windowBytes) {
                end = Math.min(size - 1, start + windowBytes - 1);
            }
        }
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= size) {
        return { ok: false, status: 416 };
    }

    return {
        ok: true,
        status: 206,
        start,
        end,
        contentLength: Math.max(0, end - start + 1),
    };
}

function createSafeFileWebStream(filePath, opts = {}) {
    const start = Math.max(0, Number(opts.start) || 0);
    const end = Math.max(start, Number(opts.end) || 0);
    const contentLength = Number.isFinite(opts.contentLength) ? opts.contentLength : (end - start + 1);
    const signal = opts.signal || null;
    const highWaterMark = Number(opts.highWaterMark) > 0 ? Number(opts.highWaterMark) : DEFAULT_STREAM_HIGH_WATER_MARK;

    if (contentLength <= 0) {
        return new ReadableStream({
            start(controller) {
                controller.close();
            },
        });
    }

    let nodeStream = null;
    let settled = false;
    let abortHandler = null;

    const cleanup = () => {
        if (settled) return;
        settled = true;
        if (signal && abortHandler) {
            try { signal.removeEventListener('abort', abortHandler); } catch (_) {}
            abortHandler = null;
        }
        if (nodeStream) {
            const target = nodeStream;
            nodeStream = null;
            _activeReadStreams = Math.max(0, _activeReadStreams - 1);
            try {
                target.removeAllListeners('data');
                target.removeAllListeners('end');
                target.removeAllListeners('error');
                if (!target.destroyed) target.destroy();
            } catch (_) {}
        }
    };

    return new ReadableStream({
        start(controller) {
            if (signal?.aborted) {
                settled = true;
                try { controller.close(); } catch (_) {}
                return;
            }

            try {
                nodeStream = (opts.createReadStream || fs.createReadStream)(filePath, {
                    start,
                    end,
                    highWaterMark,
                });
                _activeReadStreams++;
            } catch (err) {
                settled = true;
                controller.error(err);
                return;
            }

            abortHandler = () => {
                cleanup();
                try { controller.close(); } catch (_) {}
            };
            if (signal && typeof signal.addEventListener === 'function') {
                signal.addEventListener('abort', abortHandler, { once: true });
            }

            nodeStream.on('data', (chunk) => {
                if (settled) return;
                try {
                    controller.enqueue(chunk);
                    if (nodeStream && controller.desiredSize !== null && controller.desiredSize <= 0) {
                        nodeStream.pause();
                    }
                } catch (_) {
                    cleanup();
                }
            });

            nodeStream.once('end', () => {
                if (settled) return;
                cleanup();
                try { controller.close(); } catch (_) {}
            });

            nodeStream.once('close', () => {
                if (!settled) {
                    cleanup();
                    try { controller.close(); } catch (_) {}
                }
            });

            nodeStream.once('error', (err) => {
                if (settled) return;
                cleanup();
                try { controller.error(err); } catch (_) {}
            });
        },
        pull() {
            if (!settled && nodeStream && nodeStream.isPaused()) {
                try { nodeStream.resume(); } catch (_) {}
            }
        },
        cancel() {
            cleanup();
        },
    });
}

module.exports = {
    VIDEO_STREAM_EXTS,
    DEFAULT_OPEN_RANGE_WINDOW_BYTES,
    statMediaFileAsync,
    buildWeakEtag,
    resolveMediaByteRange,
    createSafeFileWebStream,
    _test: {
        getActiveReadStreams: () => _activeReadStreams,
        clearStatCache: () => {
            _statCache.clear();
            _statInflight.clear();
        },
    },
};
