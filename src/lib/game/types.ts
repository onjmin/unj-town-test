// 箱庭 DDL の型と検証。DDL の書き方は docs/DDL.md を参照。

/** 箱庭の表示高さ（論理px）。全箱庭で固定。 */
export const VIEW_H = 288;
/** 地面の帯の高さ。 */
export const GROUND_H = 32;
/** エディタのグリッド。 */
export const GRID = 16;
export const MIN_WIDTH = 320;
export const MAX_WIDTH = 4800;
export const MAX_OBJECTS = 300;

export const DEFAULT_AVATAR = '/assets/avatar.png';

/** none: 判定なし / solid: 壁 / floor: 上にだけ乗れる床 */
export type ColliderKind = 'none' | 'solid' | 'floor';

export interface TownObject {
	/** 画像。`/assets/...`（同梱素材）か https の PNG。 */
	src: string;
	/** 画像の中央・最下部の位置。x は箱庭左端から、y は地面からの高さ。 */
	x: number;
	y: number;
	/** 重なり順。アバターは 0。負で奥、正で手前。 */
	z?: number;
	collider?: ColliderKind;
	/** 当たり判定の [幅, 高さ]。省略時は画像サイズ。 */
	box?: [number, number];
	/** 光源の半径。暗い箱庭でこの範囲が照らされる。 */
	light?: number;
}

export interface Town {
	id: string;
	name: string;
	owner?: string;
	width: number;
	/** 左右につながる箱庭の id。なければ行き止まり。 */
	left?: string | null;
	right?: string | null;
	spawn?: { x: number; y: number };
	sky?: string;
	ground?: string;
	/** 暗さ 0〜1。0 は昼、1 に近いほど光源の外が見えなくなる。 */
	dark?: number;
	objects: TownObject[];
}

export const TOWN_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

export function isValidSrc(src: unknown): src is string {
	return (
		typeof src === 'string' &&
		src.length <= 2048 &&
		(/^\/assets\/[\w.-]+\.png$/.test(src) || /^https:\/\/[^\s"'<>]+$/.test(src))
	);
}

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
	typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;

/** 外から来た JSON を箱庭として読む。壊れた値は安全な値に丸め、読めなければ null。 */
export function parseTown(raw: unknown): Town | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	if (typeof r.id !== 'string' || !TOWN_ID.test(r.id)) return null;
	const width = num(r.width, MIN_WIDTH, MAX_WIDTH, 960);
	const neighbor = (v: unknown) => (typeof v === 'string' && TOWN_ID.test(v) ? v : null);
	const color = (v: unknown) => (typeof v === 'string' && COLOR.test(v) ? v : undefined);
	const maxY = VIEW_H - GROUND_H;

	const objects: TownObject[] = [];
	for (const o of Array.isArray(r.objects) ? r.objects.slice(0, MAX_OBJECTS) : []) {
		if (!o || typeof o !== 'object' || !isValidSrc(o.src)) continue;
		const obj: TownObject = { src: o.src, x: num(o.x, 0, width, 0), y: num(o.y, 0, maxY, 0) };
		const z = num(o.z, -99, 99, 0);
		if (z) obj.z = z;
		if (o.collider === 'solid' || o.collider === 'floor') obj.collider = o.collider;
		if (Array.isArray(o.box) && o.box.length === 2) {
			obj.box = [num(o.box[0], 1, 1024, 16), num(o.box[1], 1, 512, 16)];
		}
		const light = num(o.light, 0, 400, 0);
		if (light) obj.light = light;
		objects.push(obj);
	}

	const town: Town = {
		id: r.id,
		name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 32) : r.id,
		width,
		left: neighbor(r.left),
		right: neighbor(r.right),
		objects
	};
	if (typeof r.owner === 'string') town.owner = r.owner.slice(0, 32);
	const sp = r.spawn as Record<string, unknown> | undefined;
	if (sp && typeof sp === 'object') town.spawn = { x: num(sp.x, 0, width, 64), y: num(sp.y, 0, maxY, 0) };
	const sky = color(r.sky);
	if (sky) town.sky = sky;
	const ground = color(r.ground);
	if (ground) town.ground = ground;
	if (typeof r.dark === 'number' && r.dark > 0) town.dark = Math.min(1, Math.round(r.dark * 100) / 100);
	return town;
}

/** アバター用スプライトの仕様。横3コマ（立ち・歩き1・歩き2）、右斜め前向き。 */
export const AVATAR_SPEC = { frames: 3, minW: 8, maxW: 64, minH: 8, maxH: 96, maxBytes: 48 * 1024 };

export function checkAvatarSize(w: number, h: number): string | null {
	const s = AVATAR_SPEC;
	if (w % s.frames !== 0) return `横幅が${s.frames}の倍数ではありません（横${s.frames}コマ並べてください）`;
	const fw = w / s.frames;
	if (fw < s.minW || fw > s.maxW) return `1コマの幅は ${s.minW}〜${s.maxW}px にしてください（いま ${fw}px）`;
	if (h < s.minH || h > s.maxH) return `高さは ${s.minH}〜${s.maxH}px にしてください（いま ${h}px）`;
	return null;
}
