// リポジトリ直下の towns/*.json（箱庭 DDL）をビルド時に読み込む。
import { parseTown, type Town } from '#lib/game/types.ts';

const files = import.meta.glob('/towns/*.json', { eager: true, import: 'default' });

export const catalog = new Map<string, Town>();
for (const [path, raw] of Object.entries(files)) {
	const town = parseTown(raw);
	const id = path.split('/').pop()!.replace('.json', '');
	if (!town || town.id !== id) throw new Error(`${path}: 箱庭 DDL が読めないか、id がファイル名と違います`);
	catalog.set(id, town);
}
