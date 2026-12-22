'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function downloadAssetWithRetry(asset, maxAttempts = 6) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const response = await fetch(asset.url, {
                headers: {
                    'User-Agent': 'VideoKit-CI/4.7.11-beta',
                    'Accept': 'application/octet-stream',
                },
            });
            if (!response.ok) {
                const retryable = response.status === 429 || response.status === 618 || response.status >= 500;
                const err = new Error(`Download failed: ${asset.name} ${response.status}`);
                if (retryable && attempt < maxAttempts) {
                    const delayMs = 1500 * Math.pow(2, attempt - 1);
                    console.warn(`[prepare-macos-runtime] ${err.message} (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`);
                    await SLEEP(delayMs);
                    continue;
                }
                throw err;
            }
            const bytes = Buffer.from(await response.arrayBuffer());
            const digest = 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex');
            if (digest !== asset.digest) {
                const err = new Error(`Checksum mismatch: ${asset.name}`);
                if (attempt < maxAttempts) {
                    const delayMs = 1500 * Math.pow(2, attempt - 1);
                    console.warn(`[prepare-macos-runtime] ${err.message} (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`);
                    await SLEEP(delayMs);
                    continue;
                }
                throw err;
            }
            return bytes;
        } catch (err) {
            lastError = err;
            if (attempt < maxAttempts && !/Checksum mismatch/.test(err.message)) {
                const delayMs = 1500 * Math.pow(2, attempt - 1);
                console.warn(`[prepare-macos-runtime] Fetch error for ${asset.name}: ${err.message} (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`);
                await SLEEP(delayMs);
                continue;
            }
            throw err;
        }
    }
    throw lastError || new Error(`Download failed: ${asset.name}`);
}

async function main() {
    const arch = process.argv[2];
    if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(arch) || process.arch !== arch) {
        throw Error('Use the matching native macOS runner');
    }
    const root = path.resolve(__dirname, '..');
    const vendor = path.join(root, 'vendor/darwin');
    fs.mkdirSync(path.join(vendor, 'ffmpeg'), { recursive: true });
    const assets = require('./macos-runtime-assets.json')[arch];
    for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        const bytes = await downloadAssetWithRetry(asset);
        const dest = path.join(vendor, asset.target === 'python.tar.gz' ? asset.target : 'ffmpeg/' + asset.target);
        fs.writeFileSync(dest, bytes);
        if (asset.target === 'python.tar.gz') {
            execFileSync('tar', ['-xzf', dest, '-C', vendor]);
            fs.unlinkSync(dest);
        } else if (['ffmpeg', 'ffprobe'].includes(asset.target)) {
            if (process.platform !== 'win32') fs.chmodSync(dest, 0o755);
        }
        if (i < assets.length - 1) await SLEEP(350);
    }
    const python = path.join(vendor, 'python/bin/python3');
    execFileSync(python, ['-m', 'pip', 'install', '-r', 'requirements-edge.txt', 'yt-dlp', 'requests'], { cwd: root, stdio: 'inherit' });
    execFileSync(python, ['-c', 'import edge_tts, yt_dlp, requests; print("Bundled Python runtime OK")'], { stdio: 'inherit' });
    for (const tool of ['ffmpeg', 'ffprobe']) {
        execFileSync(path.join(vendor, 'ffmpeg', tool), ['-version'], { stdio: 'inherit' });
    }
}

main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
});
