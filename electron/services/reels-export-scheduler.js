'use strict';
const os = require('node:os');

function estimateExportBytes(params = {}) {
    const width = Math.max(1, Number(params.targetWidth || params.width) || 1080);
    const height = Math.max(1, Number(params.targetHeight || params.height) || 1920);
    const duration = Math.max(0, Number(params.duration) || 0);
    const bgPoolCount = Array.isArray(params.bgClipPool) ? params.bgClipPool.length : 0;
    const durationScale = duration >= 75 ? 1.45 : 1;
    const poolBytes = bgPoolCount > 4 ? Math.min(256 * 1024 * 1024, (bgPoolCount - 4) * 24 * 1024 * 1024) : 0;
    // Decoded frame cache, in-flight snapshots, compositing surfaces and decoder overhead.
    return Math.ceil((width * height * 4 * 25 + 96 * 1024 * 1024) * durationScale + poolBytes);
}

function computeExportMemoryBudgetBytes(totalMemBytes) {
    const total = Math.max(512 * 1024 * 1024, Number(totalMemBytes) || os.totalmem() || 4 * 1024 * 1024 * 1024);
    return Math.max(512 * 1024 * 1024, Math.min(12 * 1024 * 1024 * 1024, Math.floor(total * 0.35)));
}

function getRecommendedExportConcurrency({ cpuCount, totalMemBytes } = {}) {
    const cpuThreads = Math.max(1, Number(cpuCount) || (os.availableParallelism?.() || os.cpus().length) || 4);
    const totalBytes = Math.max(512 * 1024 * 1024, Number(totalMemBytes) || os.totalmem() || 4 * 1024 * 1024 * 1024);
    const totalRamGb = Math.max(1, Math.round((totalBytes / (1024 ** 3)) * 10) / 10);
    const budgetBytes = computeExportMemoryBudgetBytes(totalBytes);
    const stdJobBytes = estimateExportBytes({ width: 1080, height: 1920 });
    const memSlots = Math.max(1, Math.floor(budgetBytes / Math.max(1, stdJobBytes)));
    const maxAllowed = Math.max(1, Math.min(10, memSlots, Math.max(3, Math.ceil(cpuThreads * 0.75))));
    const recommendedMax = Math.max(1, Math.min(maxAllowed, Math.floor(cpuThreads * 0.4), Math.floor(memSlots * 0.65) || 1));
    const recommendedMin = Math.max(1, Math.min(recommendedMax, Math.max(2, recommendedMax - 2)));
    return {
        cpuThreads,
        totalRamGb,
        budgetBytes,
        recommendedMin,
        recommendedMax: Math.max(recommendedMin, recommendedMax),
        maxAllowed,
    };
}

class ReelsExportScheduler {
    constructor({ maxActive, maxBytes, cpuCount, totalMemBytes } = {}) {
        const rec = getRecommendedExportConcurrency({ cpuCount, totalMemBytes });
        this._explicitMaxActive = Number.isFinite(Number(maxActive)) && Number(maxActive) > 0;
        this._explicitMaxBytes = Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0;
        this.hardwareMaxActive = rec.maxAllowed;
        this.recommendedMin = rec.recommendedMin;
        this.recommendedMax = rec.recommendedMax;
        this.cpuThreads = rec.cpuThreads;
        this.totalRamGb = rec.totalRamGb;
        this.maxActive = this._explicitMaxActive ? Math.max(1, Math.floor(Number(maxActive))) : Math.max(1, Math.min(3, rec.recommendedMax));
        this.maxBytes = this._explicitMaxBytes ? Math.max(64 * 1024 * 1024, Math.floor(Number(maxBytes))) : rec.budgetBytes;
        this.active = 0; this.bytes = 0; this.queue = [];
    }
    setRequestedConcurrency(requested, { force = false } = {}) {
        if (this._explicitMaxActive && !force) return this.maxActive;
        const parsed = parseInt(requested, 10);
        if (!Number.isFinite(parsed) || parsed <= 0) return this.maxActive;
        const cap = force ? 10 : Math.max(1, this.hardwareMaxActive || 10);
        const next = Math.max(1, Math.min(cap, parsed));
        if (next !== this.maxActive) {
            this.maxActive = next;
            this.drain();
        }
        return this.maxActive;
    }
    getStatus() {
        return {
            active: this.active,
            waiting: this.queue.length,
            maxActive: this.maxActive,
            hardwareMaxActive: this.hardwareMaxActive,
            maxBytes: this.maxBytes,
            usedBytes: this.bytes,
            recommendedMin: this.recommendedMin,
            recommendedMax: this.recommendedMax,
            cpuThreads: this.cpuThreads,
            totalRamGb: this.totalRamGb,
        };
    }
    acquire(params, { signal, onQueue } = {}) {
        if (signal?.aborted) return Promise.reject(new Error('__CANCELLED__'));
        return new Promise((resolve, reject) => {
            const job = { bytes: estimateExportBytes(params), signal, resolve, reject };
            job.abort = () => {
                const index = this.queue.indexOf(job);
                if (index < 0) return;
                this.queue.splice(index, 1); signal.removeEventListener('abort', job.abort);
                reject(new Error('__CANCELLED__')); this.drain();
            };
            signal?.addEventListener('abort', job.abort, { once: true });
            this.queue.push(job); this.drain();
            if (this.queue.includes(job)) onQueue?.({ active: this.active, waiting: this.queue.length, maxActive: this.maxActive });
        });
    }
    drain() {
        while (this.queue.length && this.active < this.maxActive) {
            const job = this.queue[0];
            if (this.active && this.bytes + job.bytes > this.maxBytes) break;
            if (this.active >= 1 && typeof os.freemem === 'function' && os.freemem() < 1536 * 1024 * 1024) break;
            this.queue.shift(); job.signal?.removeEventListener('abort', job.abort);
            this.active++; this.bytes += job.bytes;
            let released = false;
            job.resolve(() => {
                if (released) return; released = true;
                this.active--; this.bytes -= job.bytes; this.drain();
            });
        }
    }
}
module.exports = { ReelsExportScheduler, estimateExportBytes, computeExportMemoryBudgetBytes, getRecommendedExportConcurrency };
