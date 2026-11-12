// 箱庭の本体。物理・カメラ・描画・エディタ操作をまとめて持つ。
// 画面の部品（ボタンやチャット欄）は Svelte 側にあり、ここは canvas だけを扱う。
import { fileUrl, loadTown, rememberTown, writeDraft } from './towns';
import {
	checkAvatarSize,
	DEFAULT_AVATAR,
	GRID,
	GROUND_H,
	MAX_OBJECTS,
	VIEW_H,
	type Town,
	type TownObject
} from './types';

const SPEED = 120; // px/秒
const GRAVITY = 900;
const JUMP = 330; // 60px ほど跳べる
const MAX_FALL = 600;
const PW = 14; // アバターの当たり判定（足元中央基準）
const PH = 28;
const STEP = 1 / 60;
const SEND_INTERVAL = 0.1; // 位置送信は最大でも秒10回
const BUBBLE_SEC = 6;
const GROUND_Y = VIEW_H - GROUND_H; // 地面の画面Y

interface Box {
	l: number;
	r: number;
	b: number;
	t: number;
	kind: 'solid' | 'floor';
}

interface Actor {
	name: string;
	avatar: string;
	x: number;
	y: number;
	dir: 1 | -1;
	walkT: number;
	moving: boolean;
	grounded: boolean;
	bubble: string[];
	bubbleUntil: number;
}

interface Peer extends Actor {
	id: string;
	tx: number;
	ty: number;
}

export interface PeerInfo {
	id: string;
	name: string;
	x: number;
	y: number;
	dir: number;
	avatar?: string | null;
}

export interface GameHooks {
	/** 隣の箱庭へ歩いて移った。 */
	onTown(town: Town): void;
	/** 自分の位置が変わった（送信用に間引き済み）。 */
	onMove(x: number, y: number, dir: 1 | -1): void;
	/** エディタでオブジェクトが選ばれた／選択が外れた。 */
	onPick(index: number | null): void;
	/** エディタで箱庭が書き換わった。 */
	onEdit(): void;
}

// ---- 画像 ----
const images = new Map<string, HTMLImageElement>();
function getImage(src: string): HTMLImageElement {
	let im = images.get(src);
	if (!im) {
		im = new Image();
		im.src = fileUrl(src);
		images.set(src, im);
	}
	return im;
}
const ready = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0;

/** 仕様に合うスプライトならそれを、合わない・読めないなら標準アバターを返す。 */
function sheetOf(src: string): HTMLImageElement {
	const im = getImage(src);
	if (ready(im) && !checkAvatarSize(im.naturalWidth, im.naturalHeight)) return im;
	return getImage(DEFAULT_AVATAR);
}

export class Game {
	cur: Town;
	left: Town | null = null;
	right: Town | null = null;

	me: Actor & { vx: number; vy: number };
	input = { left: false, right: false, jump: false, down: false };
	peers = new Map<string, Peer>();

	edit = false;
	/** エディタで置く素材。null のときタップは選択になる。 */
	placeSrc: string | null = null;
	picked: number | null = null;

	private ctx: CanvasRenderingContext2D;
	private lightCv = document.createElement('canvas');
	private lightCtx = this.lightCv.getContext('2d')!;
	private viewW = 320;
	private dpr = 1;
	private camX = 0;
	private raf = 0;
	private last = 0;
	private acc = 0;
	private now = 0;
	private sendT = 0;
	private sent = '';
	private ptr: { x: number; y: number; long: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
	private ro: ResizeObserver;
	private off: (() => void)[] = [];

	constructor(
		private canvas: HTMLCanvasElement,
		town: Town,
		me: { name: string; avatar: string },
		private hooks: GameHooks
	) {
		this.ctx = canvas.getContext('2d')!;
		this.cur = town;
		rememberTown(town);
		this.me = {
			name: me.name,
			avatar: me.avatar,
			x: 0,
			y: 0,
			vx: 0,
			vy: 0,
			dir: 1,
			walkT: 0,
			moving: false,
			grounded: true,
			bubble: [],
			bubbleUntil: 0
		};
		this.respawn();
		this.ro = new ResizeObserver(() => this.resize());
		this.ro.observe(canvas);
		this.resize();
		this.camX = this.cameraTarget();
		this.loadNeighbors();

		const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
			canvas.addEventListener(type, fn);
			this.off.push(() => canvas.removeEventListener(type, fn));
		};
		on('pointerdown', (e) => this.pointerDown(e));
		on('pointermove', (e) => this.pointerMove(e));
		on('pointerup', (e) => this.pointerUp(e));
		on('pointercancel', () => this.pointerCancel());
		on('contextmenu', (e) => e.preventDefault());

		this.raf = requestAnimationFrame((t) => this.loop(t));
	}

	destroy() {
		cancelAnimationFrame(this.raf);
		this.ro.disconnect();
		this.pointerCancel();
		for (const f of this.off) f();
	}

	// ---- 箱庭の切り替え ----

	/** 現在の箱庭を差し替える（下書きの破棄や DDL の読み込み直し用）。 */
	replaceTown(town: Town) {
		this.cur = town;
		rememberTown(town);
		this.picked = null;
		this.me.x = Math.min(this.me.x, town.width);
		this.loadNeighbors();
	}

	private loadNeighbors() {
		const town = this.cur;
		const load = (id: string | null | undefined, side: 'left' | 'right') => {
			if (!id || id === town.id) {
				this[side] = null;
				return;
			}
			if (this[side]?.id !== id) this[side] = null;
			loadTown(id).then((t) => {
				if (this.cur === town) this[side] = t;
			});
		};
		load(town.left, 'left');
		load(town.right, 'right');
	}

	/** 歩いて隣へ移る。座標系の原点を新しい箱庭の左端へずらすだけなので、見た目は途切れない。 */
	private enter(next: Town, dx: number) {
		const prev = this.cur;
		this.me.x += dx;
		this.camX += dx;
		this.cur = next;
		// 来た側はもう読み込み済みなので、そのまま隣として残す
		if (dx > 0) {
			this.right = prev;
			this.left = null;
		} else {
			this.left = prev;
			this.right = null;
		}
		this.peers.clear();
		this.picked = null;
		this.loadNeighbors();
		this.hooks.onTown(next);
		this.hooks.onPick(null);
	}

	respawn() {
		const s = this.cur.spawn ?? { x: 64, y: 0 };
		this.me.x = Math.min(s.x, this.cur.width);
		this.me.y = s.y;
		this.me.vx = this.me.vy = 0;
	}

	// ---- ほかの人 ----

	setPeers(list: PeerInfo[]) {
		this.peers.clear();
		for (const p of list) this.upsertPeer(p);
	}

	upsertPeer(p: PeerInfo) {
		this.peers.set(p.id, {
			id: p.id,
			name: p.name,
			avatar: p.avatar || DEFAULT_AVATAR,
			x: p.x,
			y: p.y,
			tx: p.x,
			ty: p.y,
			dir: p.dir < 0 ? -1 : 1,
			walkT: 0,
			moving: false,
			grounded: true,
			bubble: [],
			bubbleUntil: 0
		});
	}

	movePeer(id: string, x: number, y: number, dir: number) {
		const p = this.peers.get(id);
		if (!p) return;
		p.tx = x;
		p.ty = y;
		p.dir = dir < 0 ? -1 : 1;
	}

	removePeer(id: string) {
		this.peers.delete(id);
	}

	/** 吹き出しを出す。id が null なら自分。 */
	say(id: string | null, text: string) {
		const a = id === null ? this.me : this.peers.get(id);
		if (!a) return;
		a.bubble = this.wrap(text);
		a.bubbleUntil = this.now + BUBBLE_SEC;
	}

	// ---- ループ ----

	private loop(t: number) {
		this.raf = requestAnimationFrame((n) => this.loop(n));
		const dt = Math.min(0.1, (t - this.last) / 1000 || 0);
		this.last = t;
		this.now += dt;
		this.acc += dt;
		while (this.acc >= STEP) {
			this.step(STEP);
			this.acc -= STEP;
		}
		this.updatePeers(dt);
		this.camX += (this.cameraTarget() - this.camX) * Math.min(1, dt * 10);
		this.sendT += dt;
		if (this.sendT >= SEND_INTERVAL) {
			const m = this.me;
			const key = `${Math.round(m.x)},${Math.round(m.y)},${m.dir}`;
			if (key !== this.sent) {
				this.sent = key;
				this.sendT = 0;
				this.hooks.onMove(Math.round(m.x), Math.round(m.y), m.dir);
			}
		}
		this.draw();
	}

	private boxes(): Box[] {
		const out: Box[] = [];
		const add = (t: Town | null, off: number) => {
			if (!t) return;
			for (const o of t.objects) {
				if (o.collider !== 'solid' && o.collider !== 'floor') continue;
				const size = this.sizeOf(o);
				if (!size) continue;
				const [w, h] = o.box ?? size;
				out.push({ l: off + o.x - w / 2, r: off + o.x + w / 2, b: o.y, t: o.y + h, kind: o.collider });
			}
		};
		add(this.cur, 0);
		if (this.left) add(this.left, -this.left.width);
		add(this.right, this.cur.width);
		return out;
	}

	private step(dt: number) {
		const p = this.me;
		const inp = this.input;
		p.vx = ((inp.right ? 1 : 0) - (inp.left ? 1 : 0)) * SPEED;
		if (p.vx) p.dir = p.vx > 0 ? 1 : -1;

		if (this.edit) {
			// 編集中はノークリップ：重力も当たり判定もなく、上下にも動ける
			p.vy = ((inp.jump ? 1 : 0) - (inp.down ? 1 : 0)) * SPEED;
			p.x += p.vx * dt;
			p.y = Math.min(GROUND_Y - PH, Math.max(0, p.y + p.vy * dt));
			p.grounded = p.y === 0;
		} else {
			if (inp.jump && p.grounded) {
				p.vy = JUMP;
				p.grounded = false;
			}
			p.vy = Math.max(-MAX_FALL, p.vy - GRAVITY * dt);
			const boxes = this.boxes();
			const hw = PW / 2;

			p.x += p.vx * dt;
			for (const b of boxes) {
				if (b.kind !== 'solid') continue;
				if (p.x + hw > b.l && p.x - hw < b.r && p.y < b.t && p.y + PH > b.b) {
					if (p.vx > 0) p.x = b.l - hw;
					else if (p.vx < 0) p.x = b.r + hw;
				}
			}

			const prevY = p.y;
			p.y += p.vy * dt;
			p.grounded = false;
			for (const b of boxes) {
				if (p.x + hw <= b.l || p.x - hw >= b.r) continue;
				if (b.kind === 'solid') {
					if (p.y < b.t && p.y + PH > b.b) {
						// 埋まったときも上へ押し出すので、壁の中で詰むことはない
						if (p.vy <= 0) {
							p.y = b.t;
							p.grounded = true;
						} else {
							p.y = b.b - PH;
						}
						p.vy = 0;
					}
				} else if (p.vy <= 0 && prevY >= b.t && p.y < b.t) {
					p.y = b.t;
					p.vy = 0;
					p.grounded = true;
				}
			}
			// 地面より下には落ちない（落下死なし）
			if (p.y <= 0) {
				p.y = 0;
				p.vy = 0;
				p.grounded = true;
			}
		}

		// 箱庭の端：隣が読み込めていれば移り、なければ行き止まり
		if (p.x < 0) {
			if (this.left) this.enter(this.left, this.left.width);
			else p.x = 0;
		} else if (p.x > this.cur.width) {
			if (this.right) this.enter(this.right, -this.cur.width);
			else p.x = this.cur.width;
		}

		p.moving = p.vx !== 0;
		p.walkT = p.moving ? p.walkT + dt : 0;
	}

	private updatePeers(dt: number) {
		const k = Math.min(1, dt * 12);
		for (const p of this.peers.values()) {
			const dx = p.tx - p.x;
			const dy = p.ty - p.y;
			// 離れすぎたら補間せず飛ばす
			if (Math.abs(dx) > 200) p.x = p.tx;
			else p.x += dx * k;
			p.y += dy * k;
			p.moving = Math.abs(dx) > 1;
			p.grounded = Math.abs(dy) < 1.5;
			p.walkT = p.moving ? p.walkT + dt : 0;
		}
	}

	private cameraTarget() {
		const min = this.left ? -this.left.width : 0;
		const max = this.cur.width + (this.right ? this.right.width : 0) - this.viewW;
		if (max < min) return (min + max) / 2;
		return Math.min(max, Math.max(min, this.me.x - this.viewW / 2));
	}

	private resize() {
		this.viewW = Math.max(1, Math.round(this.canvas.clientWidth));
		// 等倍表示。devicePixelRatio の分だけ実ピクセルを増やす
		this.dpr = window.devicePixelRatio || 1;
		for (const c of [this.canvas, this.lightCv]) {
			c.width = Math.round(this.viewW * this.dpr);
			c.height = Math.round(VIEW_H * this.dpr);
		}
	}

	// ---- 描画（背景 → 物とアバター → 明暗 → 名前と吹き出し → 編集用の線）----

	private towns(): [Town, number][] {
		const list: [Town, number][] = [[this.cur, 0]];
		if (this.left) list.push([this.left, -this.left.width]);
		if (this.right) list.push([this.right, this.cur.width]);
		return list;
	}

	private sizeOf(o: TownObject): [number, number] | null {
		const im = getImage(o.src);
		return ready(im) ? [im.naturalWidth, im.naturalHeight] : null;
	}

	private draw() {
		const { ctx, viewW } = this;
		const cx = Math.round(this.camX);
		const towns = this.towns();
		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		ctx.imageSmoothingEnabled = false;
		ctx.fillStyle = '#0b0c14';
		ctx.fillRect(0, 0, viewW, VIEW_H);

		// 背景
		for (const [t, off] of towns) {
			ctx.fillStyle = t.sky ?? '#8fd3ff';
			ctx.fillRect(off - cx, 0, t.width, GROUND_Y);
			ctx.fillStyle = t.ground ?? '#5a9b4a';
			ctx.fillRect(off - cx, GROUND_Y, t.width, GROUND_H);
			ctx.fillStyle = 'rgba(0,0,0,0.25)';
			ctx.fillRect(off - cx, GROUND_Y, t.width, 2);
		}

		// 物とアバターを z 順に
		const items: { z: number; draw: () => void }[] = [];
		for (const [t, off] of towns) {
			t.objects.forEach((o) => {
				const x = off + o.x - cx;
				if (x < -600 || x > viewW + 600) return;
				items.push({ z: o.z ?? 0, draw: () => this.drawObject(o, x) });
			});
		}
		for (const p of this.peers.values()) items.push({ z: 0, draw: () => this.drawActor(p, cx) });
		items.push({ z: 0, draw: () => this.drawActor(this.me, cx) });
		items.sort((a, b) => a.z - b.z);
		for (const it of items) it.draw();

		this.drawLight(towns, cx);

		for (const p of this.peers.values()) this.drawLabel(p, cx);
		this.drawLabel(this.me, cx);

		if (this.edit) this.drawEditor(cx);
	}

	private drawObject(o: TownObject, x: number) {
		const size = this.sizeOf(o);
		if (!size) {
			if (this.edit) {
				this.ctx.strokeStyle = '#ff5fa2';
				this.ctx.strokeRect(x - 8 + 0.5, GROUND_Y - o.y - 16 + 0.5, 16, 16);
			}
			return;
		}
		this.ctx.drawImage(getImage(o.src), Math.round(x - size[0] / 2), GROUND_Y - o.y - size[1]);
	}

	private drawActor(a: Actor, cx: number) {
		const sheet = sheetOf(a.avatar);
		if (!ready(sheet)) return;
		const fw = sheet.naturalWidth / 3;
		const fh = sheet.naturalHeight;
		// 0:立ち 1:歩き1 2:歩き2。空中は歩き1。
		const frame = !a.grounded ? 1 : a.moving ? [1, 0, 2, 0][Math.floor(a.walkT * 8) % 4] : 0;
		const { ctx } = this;
		ctx.save();
		ctx.translate(Math.round(a.x) - cx, GROUND_Y - Math.round(a.y));
		if (a.dir < 0) ctx.scale(-1, 1); // 左向きは左右反転
		ctx.drawImage(sheet, frame * fw, 0, fw, fh, -Math.floor(fw / 2), -fh, fw, fh);
		ctx.restore();
	}

	private drawLight(towns: [Town, number][], cx: number) {
		if (!towns.some(([t]) => t.dark)) return;
		const { lightCtx: l, ctx, viewW } = this;
		const fade = this.edit ? 0.4 : 1; // 編集中は見やすく
		l.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		l.globalCompositeOperation = 'source-over';
		l.clearRect(0, 0, viewW, VIEW_H);
		for (const [t, off] of towns) {
			if (!t.dark) continue;
			l.fillStyle = `rgba(4,5,14,${t.dark * fade})`;
			l.fillRect(off - cx, 0, t.width, VIEW_H);
		}
		const lights: [number, number, number][] = [];
		for (const [t, off] of towns) {
			for (const o of t.objects) {
				if (!o.light) continue;
				const h = this.sizeOf(o)?.[1] ?? 32;
				lights.push([off + o.x - cx, GROUND_Y - o.y - h + 8, o.light]);
			}
		}
		// 自分とほかの人のまわりは少しだけ見える
		for (const a of [this.me, ...this.peers.values()]) lights.push([a.x - cx, GROUND_Y - a.y - 16, 36]);

		l.globalCompositeOperation = 'destination-out';
		for (const [x, y, r] of lights) {
			if (x < -r || x > viewW + r) continue;
			const g = l.createRadialGradient(x, y, 0, x, y, r);
			g.addColorStop(0, 'rgba(0,0,0,0.95)');
			g.addColorStop(0.5, 'rgba(0,0,0,0.5)');
			g.addColorStop(1, 'rgba(0,0,0,0)');
			l.fillStyle = g;
			l.fillRect(x - r, y - r, r * 2, r * 2);
		}
		ctx.drawImage(this.lightCv, 0, 0, viewW, VIEW_H);
	}

	private wrap(text: string): string[] {
		const { ctx } = this;
		ctx.font = '12px sans-serif';
		const lines: string[] = [];
		let line = '';
		for (const ch of text) {
			if (ctx.measureText(line + ch).width > 132) {
				lines.push(line);
				line = '';
				if (lines.length === 3) break;
			}
			line += ch;
		}
		if (lines.length < 3 && line) lines.push(line);
		else if (lines.length === 3 && line) lines[2] = lines[2].slice(0, -1) + '…';
		return lines;
	}

	private drawLabel(a: Actor, cx: number) {
		const { ctx } = this;
		const sheet = sheetOf(a.avatar);
		const top = GROUND_Y - Math.round(a.y) - (ready(sheet) ? sheet.naturalHeight : 32);
		const x = Math.round(a.x) - cx;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';
		ctx.font = '10px sans-serif';
		ctx.lineWidth = 3;
		ctx.strokeStyle = 'rgba(0,0,0,0.7)';
		ctx.strokeText(a.name, x, top - 4);
		ctx.fillStyle = '#fff';
		ctx.fillText(a.name, x, top - 4);

		if (a.bubbleUntil <= this.now || !a.bubble.length) return;
		ctx.font = '12px sans-serif';
		const w = Math.max(...a.bubble.map((s) => ctx.measureText(s).width)) + 12;
		const h = a.bubble.length * 14 + 8;
		// 画面の外にはみ出さないよう寄せる
		const bx = Math.round(Math.min(this.viewW - w - 2, Math.max(2, x - w / 2)));
		const by = Math.max(2, top - 18 - h);
		ctx.fillStyle = 'rgba(255,255,255,0.95)';
		ctx.beginPath();
		ctx.roundRect(bx, by, w, h, 6);
		ctx.fill();
		ctx.beginPath();
		ctx.moveTo(x - 4, by + h - 1);
		ctx.lineTo(x + 4, by + h - 1);
		ctx.lineTo(x, by + h + 4);
		ctx.fill();
		ctx.fillStyle = '#16171f';
		a.bubble.forEach((s, i) => ctx.fillText(s, bx + w / 2, by + 16 + i * 14));
	}

	private drawEditor(cx: number) {
		const { ctx, viewW } = this;
		ctx.lineWidth = 1;
		ctx.strokeStyle = 'rgba(255,255,255,0.12)';
		ctx.beginPath();
		for (let x = -(((cx % GRID) + GRID) % GRID); x < viewW; x += GRID) {
			ctx.moveTo(x + 0.5, 0);
			ctx.lineTo(x + 0.5, GROUND_Y);
		}
		for (let y = GROUND_Y; y > 0; y -= GRID) {
			ctx.moveTo(0, y + 0.5);
			ctx.lineTo(viewW, y + 0.5);
		}
		ctx.stroke();

		// 箱庭の両端
		ctx.strokeStyle = '#ffd34d';
		for (const x of [0, this.cur.width]) {
			ctx.beginPath();
			ctx.moveTo(x - cx + 0.5, 0);
			ctx.lineTo(x - cx + 0.5, VIEW_H);
			ctx.stroke();
		}

		this.cur.objects.forEach((o, i) => {
			const size = this.sizeOf(o);
			if (!size) return;
			const [w, h] = o.box ?? size;
			const x = Math.round(o.x - w / 2) - cx;
			const y = GROUND_Y - o.y - h;
			if (o.collider === 'solid') {
				ctx.strokeStyle = '#ff5f5f';
				ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
			} else if (o.collider === 'floor') {
				ctx.fillStyle = '#5fd0ff';
				ctx.fillRect(x, y, w, 2);
			}
			if (i === this.picked) {
				const ix = Math.round(o.x - size[0] / 2) - cx;
				ctx.strokeStyle = '#ffffff';
				ctx.setLineDash([4, 3]);
				ctx.strokeRect(ix - 1.5, GROUND_Y - o.y - size[1] - 1.5, size[0] + 3, size[1] + 3);
				ctx.setLineDash([]);
			}
		});
	}

	// ---- エディタ（タップで置く／選ぶ、長押しで選ぶ）----

	private pointerDown(e: PointerEvent) {
		if (!this.edit) return;
		e.preventDefault();
		this.pointerCancel();
		const ptr = {
			x: e.offsetX,
			y: e.offsetY,
			long: false,
			timer: setTimeout(() => {
				ptr.long = true;
				this.pick(ptr.x, ptr.y);
			}, 450)
		};
		this.ptr = ptr;
	}

	private pointerMove(e: PointerEvent) {
		const p = this.ptr;
		if (p && Math.hypot(e.offsetX - p.x, e.offsetY - p.y) > 12) this.pointerCancel();
	}

	private pointerUp(e: PointerEvent) {
		const p = this.ptr;
		if (!p) return;
		this.pointerCancel();
		if (p.long) return;
		e.preventDefault();
		if (this.placeSrc) this.place(p.x, p.y, this.placeSrc);
		else this.pick(p.x, p.y);
	}

	private pointerCancel() {
		if (this.ptr) clearTimeout(this.ptr.timer);
		this.ptr = null;
	}

	private pick(sx: number, sy: number) {
		const wx = sx + Math.round(this.camX);
		const wy = GROUND_Y - sy;
		let best: number | null = null;
		this.cur.objects.forEach((o, i) => {
			const [w, h] = this.sizeOf(o) ?? [16, 16];
			if (wx < o.x - w / 2 || wx > o.x + w / 2 || wy < o.y || wy > o.y + h) return;
			if (best === null || (o.z ?? 0) >= (this.cur.objects[best].z ?? 0)) best = i;
		});
		this.picked = best;
		this.hooks.onPick(best);
	}

	private place(sx: number, sy: number, src: string) {
		const wx = sx + Math.round(this.camX);
		if (wx < 0 || wx > this.cur.width || this.cur.objects.length >= MAX_OBJECTS) return;
		const x = Math.round(wx / GRID) * GRID;
		const y = Math.max(0, Math.floor((GROUND_Y - sy) / GRID) * GRID);
		this.cur.objects.push({ src, x, y, z: -1 });
		this.picked = this.cur.objects.length - 1;
		this.changed();
		this.hooks.onPick(this.picked);
	}

	/** 選択中のオブジェクトを書き換える。null を渡すと削除。 */
	editPicked(fn: ((o: TownObject) => void) | null) {
		const i = this.picked;
		if (i === null || !this.cur.objects[i]) return;
		if (fn) {
			const o = this.cur.objects[i];
			fn(o);
			o.x = Math.min(this.cur.width, Math.max(0, o.x));
			o.y = Math.min(GROUND_Y, Math.max(0, o.y));
		} else {
			this.cur.objects.splice(i, 1);
			this.picked = null;
			this.hooks.onPick(null);
		}
		this.changed();
	}

	/** 編集結果を下書きとして保存する。 */
	changed() {
		writeDraft(this.cur);
		this.hooks.onEdit();
	}
}
