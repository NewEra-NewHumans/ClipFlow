'use strict';

/**
 * Portable / Archive Runtime Self-Check & Unblock Guard
 *
 * Prevents silent "UI opens fine, but video analysis / FFmpeg fails" crashes when
 * users launch a `.zip` portable build directly from Windows Explorer / WinRAR /
 * 7-Zip temp folders, macOS App Translocation, or with Mark-of-the-Web
 * (`Zone.Identifier`) flags left on bundled binaries.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const WIN_TEMP_ARCHIVE_PATTERNS = [
    { re: /\\temp\\temp\d+_[^\\]*\.zip(?:\\|$)/i, label: 'Windows 压缩包预览临时目录' },
    { re: /\\temp\\rar\$[a-z0-9._-]+(?:\\|$)/i, label: 'WinRAR 临时解压目录' },
    { re: /\\temp\\7z[a-z0-9._-]+(?:\\|$)/i, label: '7-Zip 临时解压目录' },
    { re: /\\temp\\wzse\d*\.tmp(?:\\|$)/i, label: 'WinZip 临时解压目录' },
    { re: /\\temp\\(?:bandizip|360zip|haozip|kuaizip)[^\\]*(?:\\|$)/i, label: '压缩软件临时解压目录' },
];

function detectUnextractedArchiveLaunch(execPath = process.execPath, platform = process.platform) {
    const raw = String(execPath || '').trim();
    if (!raw) return { isTempArchive: false, reason: '', advice: '' };

    if (platform === 'darwin' && /\/AppTranslocation\//i.test(raw)) {
        return {
            isTempArchive: true,
            reason: 'macOS App Translocation 只读隔离路径',
            advice: '请将 VideoKit.app 拖入「应用程序 (Applications)」文件夹后再打开，或改用 .dmg 安装包。',
        };
    }

    if (platform === 'win32') {
        const normalized = raw.replace(/\//g, '\\');
        for (const item of WIN_TEMP_ARCHIVE_PATTERNS) {
            if (item.re.test(normalized)) {
                return {
                    isTempArchive: true,
                    reason: item.label,
                    advice: '请先关闭软件，对 .zip 压缩包右键「属性 → 解除锁定」并「全部解压缩」到常规文件夹（如 D:\\VideoKit）后再运行，或直接安装 .exe 安装版。',
                };
            }
        }
    }

    return { isTempArchive: false, reason: '', advice: '' };
}

/**
 * Remove Windows Mark-of-the-Web (`:Zone.Identifier` NTFS ADS) from bundled
 * vendor binaries so Defender/SmartScreen does not silently block child
 * `ffmpeg.exe` / `ffprobe.exe` / `python.exe` launches after ZIP extraction.
 */
function unblockWindowsZoneIdentifier(filePaths = [], options = {}) {
    const platform = options.platform || process.platform;
    const removed = [];
    if (platform !== 'win32') return removed;

    const list = Array.isArray(filePaths) ? filePaths : [filePaths];
    for (const fp of list) {
        if (!fp || typeof fp !== 'string') continue;
        try {
            if (!fs.existsSync(fp)) continue;
            const adsPath = `${fp}:Zone.Identifier`;
            if (fs.existsSync(adsPath)) {
                fs.unlinkSync(adsPath);
                removed.push(fp);
            }
        } catch (_) {
            // Read-only volume, non-NTFS filesystem, or ADS absent — safe to ignore
        }
    }
    return removed;
}

function isUsableWinMediaBinary(binaryPath, options = {}) {
    if (!binaryPath || typeof binaryPath !== 'string') return false;
    try {
        const stat = fs.statSync(binaryPath);
        if (!stat.isFile() || stat.size === 0) return false;
        unblockWindowsZoneIdentifier([binaryPath], options);
        const runner = options.spawnSync || spawnSync;
        const probe = runner(binaryPath, ['-version'], {
            timeout: options.timeoutMs || 5000,
            windowsHide: true,
            stdio: 'ignore',
        });
        return !probe.error && probe.status === 0;
    } catch (_) {
        return false;
    }
}

function unblockBundledWindowsVendorBinaries(vendorRoot, options = {}) {
    if (!vendorRoot || typeof vendorRoot !== 'string') return [];
    const targets = [
        path.join(vendorRoot, 'ffmpeg', 'bin', 'ffmpeg.exe'),
        path.join(vendorRoot, 'ffmpeg', 'bin', 'ffprobe.exe'),
        path.join(vendorRoot, 'windows', 'ffmpeg', 'bin', 'ffmpeg.exe'),
        path.join(vendorRoot, 'windows', 'ffmpeg', 'bin', 'ffprobe.exe'),
        path.join(vendorRoot, 'ffmpeg', 'ffmpeg.exe'),
        path.join(vendorRoot, 'ffmpeg', 'ffprobe.exe'),
        path.join(vendorRoot, 'python', 'python.exe'),
        path.join(vendorRoot, 'python', 'python311.dll'),
        path.join(vendorRoot, 'python', '_ctypes.pyd'),
        path.join(vendorRoot, 'windows', 'python', 'python.exe'),
        path.join(vendorRoot, 'windows', 'python', 'python311.dll'),
    ];
    return unblockWindowsZoneIdentifier(targets, options);
}

module.exports = {
    detectUnextractedArchiveLaunch,
    unblockWindowsZoneIdentifier,
    isUsableWinMediaBinary,
    unblockBundledWindowsVendorBinaries,
};
