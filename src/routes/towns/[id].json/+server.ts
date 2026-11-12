// 箱庭 DDL を /towns/<id>.json として書き出す（隣の箱庭の先読みに使う）。
import { error, json } from '@sveltejs/kit';
import { catalog } from '#lib/server/catalog.ts';
import type { EntryGenerator, RequestHandler } from './$types';

export const prerender = true;
export const entries: EntryGenerator = () => [...catalog.keys()].map((id) => ({ id }));

export const GET: RequestHandler = ({ params }) => {
	const town = catalog.get(params.id);
	if (!town) error(404, '箱庭がありません');
	return json(town);
};
