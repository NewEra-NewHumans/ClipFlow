const fs = require('fs');
const path = require('path');

function createFontPreferences(profileDir) {
    const file = path.join(profileDir, 'font-preferences.json');
    let cached = null;

    const cleanStrings = (values, max = 3000) => [
        ...new Set(
            (Array.isArray(values) ? values : [])
                .filter(x => typeof x === 'string' && x.trim() && x.length <= 200)
                .map(x => x.trim())
        ),
    ].slice(0, max);

    const cleanFolders = (folders) => {
        const out = [];
        const seenIds = new Set();
        for (const raw of (Array.isArray(folders) ? folders : [])) {
            if (!raw || typeof raw !== 'object') continue;
            const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
            if (!name) continue;
            let id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 80) : '';
            if (!id || seenIds.has(id)) id = `ff_${out.length + 1}_${Math.random().toString(36).slice(2, 7)}`;
            seenIds.add(id);
            out.push({ id, name, fonts: cleanStrings(raw.fonts, 1000) });
            if (out.length >= 120) break;
        }
        return out;
    };

    function loadState(seedFavorites = [], seedFolders = []) {
        if (cached) return cached;
        if (fs.existsSync(file)) {
            let data;
            try {
                data = JSON.parse(fs.readFileSync(file, 'utf8'));
            } catch (error) {
                if (!fs.existsSync(file + '.bak')) throw error;
                data = JSON.parse(fs.readFileSync(file + '.bak', 'utf8'));
            }
            cached = {
                favorites: cleanStrings(data?.favorites),
                folders: cleanFolders(data?.folders),
            };
            return cached;
        }
        cached = {
            favorites: cleanStrings(seedFavorites),
            folders: cleanFolders(seedFolders),
        };
        if (cached.favorites.length || cached.folders.length) persistState(cached);
        return cached;
    }

    function persistState(state) {
        const favorites = cleanStrings(state?.favorites);
        const folders = cleanFolders(state?.folders);
        const body = JSON.stringify({ version: 2, favorites, folders }, null, 2);
        fs.mkdirSync(profileDir, { recursive: true });
        if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
        const tmp = file + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, body, 'utf8');
        fs.renameSync(tmp, file);
        cached = { favorites, folders };
        return cached;
    }

    function read(seed = []) {
        return [...loadState(seed).favorites];
    }

    function save(values) {
        const state = loadState();
        return [...persistState({ favorites: values, folders: state.folders }).favorites];
    }

    function toggle(family) {
        if (typeof family !== 'string' || !family.trim() || family.length > 200) {
            throw new Error('无效的字体名称');
        }
        const trimmed = family.trim();
        const state = loadState();
        const exists = state.favorites.includes(trimmed);
        const nextFavorites = exists
            ? state.favorites.filter(x => x !== trimmed)
            : [...state.favorites, trimmed];
        const nextFolders = exists
            ? state.folders.map(f => ({ ...f, fonts: f.fonts.filter(x => x !== trimmed) }))
            : state.folders;
        return [...persistState({ favorites: nextFavorites, folders: nextFolders }).favorites];
    }

    function readFolders(seedFolders = []) {
        const state = loadState([], seedFolders);
        if (!state.folders.length && Array.isArray(seedFolders) && seedFolders.length) {
            const next = persistState({ favorites: state.favorites, folders: seedFolders });
            return next.folders.map(f => ({ ...f, fonts: [...f.fonts] }));
        }
        return state.folders.map(f => ({ ...f, fonts: [...f.fonts] }));
    }

    function saveFolders(folders) {
        const state = loadState();
        const next = persistState({ favorites: state.favorites, folders });
        return next.folders.map(f => ({ ...f, fonts: [...f.fonts] }));
    }

    function createFolder(name) {
        const trimmed = typeof name === 'string' ? name.trim().slice(0, 60) : '';
        if (!trimmed) throw new Error('文件夹名称不能为空');
        const state = loadState();
        const existing = state.folders.find(f => f.name.toLowerCase() === trimmed.toLowerCase());
        if (existing) return state.folders.map(f => ({ ...f, fonts: [...f.fonts] }));
        const folder = { id: `ff_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, name: trimmed, fonts: [] };
        return saveFolders([...state.folders, folder]);
    }

    function renameFolder(id, newName) {
        const trimmed = typeof newName === 'string' ? newName.trim().slice(0, 60) : '';
        if (!trimmed) throw new Error('文件夹名称不能为空');
        const state = loadState();
        const next = state.folders.map(f => (f.id === id ? { ...f, name: trimmed } : f));
        return saveFolders(next);
    }

    function deleteFolder(id) {
        const state = loadState();
        return saveFolders(state.folders.filter(f => f.id !== id));
    }

    function setFontFolders(family, folderIds) {
        if (typeof family !== 'string' || !family.trim() || family.length > 200) {
            throw new Error('无效的字体名称');
        }
        const trimmed = family.trim();
        const idSet = new Set(Array.isArray(folderIds) ? folderIds.map(String) : []);
        const state = loadState();
        const nextFolders = state.folders.map(f => {
            const has = f.fonts.includes(trimmed);
            if (idSet.has(f.id)) {
                return has ? f : { ...f, fonts: [...f.fonts, trimmed] };
            }
            return has ? { ...f, fonts: f.fonts.filter(x => x !== trimmed) } : f;
        });
        const nextFavorites = (idSet.size > 0 && !state.favorites.includes(trimmed))
            ? [...state.favorites, trimmed]
            : state.favorites;
        const saved = persistState({ favorites: nextFavorites, folders: nextFolders });
        return {
            favorites: [...saved.favorites],
            folders: saved.folders.map(f => ({ ...f, fonts: [...f.fonts] })),
        };
    }

    return {
        read,
        save,
        toggle,
        readFolders,
        saveFolders,
        createFolder,
        renameFolder,
        deleteFolder,
        setFontFolders,
    };
}

module.exports = { createFontPreferences };
