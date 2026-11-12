import { catalog } from '#lib/server/catalog.ts';

export const load = () => ({
	towns: [...catalog.values()].map(({ id, name, owner }) => ({ id, name, owner }))
});
