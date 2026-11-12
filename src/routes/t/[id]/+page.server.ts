import { error } from '@sveltejs/kit';
import { catalog } from '#lib/server/catalog.ts';
import type { EntryGenerator, PageServerLoad } from './$types';

export const entries: EntryGenerator = () => [...catalog.keys()].map((id) => ({ id }));

export const load: PageServerLoad = ({ params }) => {
	const town = catalog.get(params.id);
	if (!town) error(404, '箱庭がありません');
	return { town };
};
