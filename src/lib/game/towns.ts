// 箱庭 DDL の読み込みと、端末内の下書き（エディタの編集結果）の保存。
import { asset, resolve } from '$app/paths';
import { parseTown, type Town } from './types';

const DRAFT = 'unj-town:draft:';

/** `/assets/...` のような同梱ファイルのパスを実際の URL にする。 */
export const fileUrl = (path: string) => (path[0] === '/' ? asset(path.slice(1) as never) : path);

export function readDraft(id: string): Town | null {
	try {
		const s = localStorage.getItem(DRAFT + id);
		const t = s ? parseTown(JSON.parse(s)) : null;
		return t && t.id === id ? t : null;
	} catch {
		return null;
	}
}

export function writeDraft(town: Town) {
	try {
		localStorage.setItem(DRAFT + town.id, JSON.stringify(town));
	} catch {
		// 保存できなくても遊べる
	}
}

export function clearDraft(id: string) {
	try {
		localStorage.removeItem(DRAFT + id);
	} catch {
		// 同上
	}
	cache.delete(id);
}

const cache = new Map<string, Promise<Town | null>>();

async function fetchTown(id: string): Promise<Town | null> {
	try {
		const res = await fetch((resolve as (path: string) => string)(`/towns/${id}.json`));
		if (!res.ok) return null;
		const t = parseTown(await res.json());
		return t && t.id === id ? t : null;
	} catch {
		return null;
	}
}

/** 下書きがあれば下書きを、なければ公開されている DDL を返す。 */
export function loadTown(id: string): Promise<Town | null> {
	let p = cache.get(id);
	if (!p) {
		const draft = readDraft(id);
		p = draft ? Promise.resolve(draft) : fetchTown(id);
		cache.set(id, p);
	}
	return p;
}

export function rememberTown(town: Town) {
	cache.set(town.id, Promise.resolve(town));
}
