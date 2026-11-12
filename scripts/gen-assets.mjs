// 標準素材（ドット絵 PNG）を static/assets に書き出す。
// 依存なしで動くよう、PNG エンコードは zlib だけで行う。
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const OUT = new URL('../static/assets/', import.meta.url);
mkdirSync(OUT, { recursive: true });

class Img {
	constructor(w, h) {
		this.w = w;
		this.h = h;
		this.d = new Uint8Array(w * h * 4);
	}
	px(x, y, hex) {
		if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
		const i = (y * this.w + x) * 4;
		const n = parseInt(hex.slice(1), 16);
		this.d[i] = n >> 16;
		this.d[i + 1] = (n >> 8) & 255;
		this.d[i + 2] = n & 255;
		this.d[i + 3] = 255;
	}
	rect(x, y, w, h, hex) {
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, hex);
	}
	save(name) {
		const row = this.w * 4 + 1;
		const raw = Buffer.alloc(row * this.h);
		for (let y = 0; y < this.h; y++) {
			Buffer.from(this.d.buffer, y * this.w * 4, this.w * 4).copy(raw, y * row + 1);
		}
		const chunk = (type, data) => {
			const body = Buffer.concat([Buffer.from(type), data]);
			const len = Buffer.alloc(4);
			len.writeUInt32BE(data.length);
			const crc = Buffer.alloc(4);
			crc.writeUInt32BE(crc32(body) >>> 0);
			return Buffer.concat([len, body, crc]);
		};
		const ihdr = Buffer.alloc(13);
		ihdr.writeUInt32BE(this.w, 0);
		ihdr.writeUInt32BE(this.h, 4);
		ihdr.set([8, 6, 0, 0, 0], 8);
		writeFileSync(
			new URL(name, OUT),
			Buffer.concat([
				Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
				chunk('IHDR', ihdr),
				chunk('IDAT', deflateSync(raw)),
				chunk('IEND', Buffer.alloc(0))
			])
		);
	}
}

// --- アバター（右斜め前向き、24x32 を 立ち・歩き1・歩き2 の順に横3コマ） ---
{
	const a = new Img(72, 32);
	const hair = '#3b2a20', skin = '#ffd9b3', shirt = '#e2584d', dark = '#a83a33';
	const pants = '#2f3b63', shoe = '#1d1d26', eye = '#22202a';
	const legs = [
		[[8, 6], [13, 6]],
		[[6, 5], [15, 6]],
		[[10, 6], [12, 5]]
	];
	for (let f = 0; f < 3; f++) {
		const o = f * 24;
		const bob = f === 0 ? 0 : 1; // 歩きコマは 1px 沈む
		a.rect(o + 5, 2 + bob, 14, 5, hair);
		a.rect(o + 5, 6 + bob, 3, 7, hair);
		a.rect(o + 8, 6 + bob, 11, 8, skin);
		a.rect(o + 12, 9 + bob, 1, 2, eye);
		a.rect(o + 16, 9 + bob, 1, 2, eye);
		a.rect(o + 7, 14 + bob, 10, 10 - bob, shirt);
		a.rect(o + 7, 21, 10, 3, dark);
		a.rect(o + (f === 1 ? 16 : 15), 15 + bob, 2, 6, skin);
		for (const [x, h] of legs[f]) {
			a.rect(o + x, 24, 3, h, pants);
			a.rect(o + x, 24 + h, 4, 2, shoe);
		}
	}
	a.save('avatar.png');
}

// --- 木 ---
{
	const t = new Img(48, 64);
	t.rect(20, 36, 8, 28, '#7a4a2b');
	t.rect(20, 36, 3, 28, '#5f3920');
	t.rect(8, 12, 32, 26, '#3f9b4b');
	t.rect(14, 4, 20, 10, '#3f9b4b');
	t.rect(2, 20, 44, 12, '#3f9b4b');
	t.rect(14, 8, 12, 6, '#6cc46a');
	t.rect(8, 18, 10, 6, '#6cc46a');
	t.rect(8, 32, 32, 6, '#2c7a3c');
	t.rect(2, 28, 8, 4, '#2c7a3c');
	t.save('tree.png');
}

// --- 家 ---
{
	const h = new Img(80, 72);
	for (let i = 0; i < 14; i++) h.rect(14 - i, 2 + i * 2, 52 + i * 2, 2, i % 2 ? '#b8483e' : '#cf5a4c');
	h.rect(6, 30, 68, 42, '#f3e3c3');
	h.rect(6, 30, 68, 3, '#d9c39a');
	h.rect(16, 46, 16, 26, '#7a4a2b');
	h.rect(28, 58, 2, 2, '#f2d04a');
	h.rect(46, 42, 18, 14, '#5f3920');
	h.rect(48, 44, 14, 10, '#9fd8f5');
	h.rect(54, 44, 2, 10, '#5f3920');
	h.save('house.png');
}

// --- ブロック（壁向け） ---
{
	const b = new Img(32, 32);
	b.rect(0, 0, 32, 32, '#b5683c');
	for (let y = 0; y < 32; y += 8) {
		b.rect(0, y + 7, 32, 1, '#6e3a1e');
		for (let x = (y / 8) % 2 ? 8 : 0; x < 32; x += 16) b.rect(x, y, 1, 7, '#6e3a1e');
		b.rect(0, y, 32, 1, '#d08a5c');
	}
	b.save('block.png');
}

// --- 足場（上にだけ乗れる床向け） ---
{
	const p = new Img(48, 8);
	p.rect(0, 0, 48, 8, '#a8763e');
	p.rect(0, 0, 48, 2, '#d3a15f');
	p.rect(0, 7, 48, 1, '#6b4720');
	for (let x = 15; x < 48; x += 16) p.rect(x, 2, 1, 5, '#6b4720');
	p.save('plank.png');
}

// --- ベンチ ---
{
	const b = new Img(40, 20);
	b.rect(0, 0, 40, 4, '#a8763e');
	b.rect(0, 8, 40, 4, '#c08a4c');
	b.rect(2, 4, 3, 4, '#6b4720');
	b.rect(35, 4, 3, 4, '#6b4720');
	b.rect(4, 12, 3, 8, '#55565f');
	b.rect(33, 12, 3, 8, '#55565f');
	b.save('bench.png');
}

// --- 看板 ---
{
	const s = new Img(24, 28);
	s.rect(11, 14, 3, 14, '#6b4720');
	s.rect(0, 0, 24, 16, '#6b4720');
	s.rect(1, 1, 22, 14, '#e8c98a');
	s.rect(4, 4, 16, 2, '#6b4720');
	s.rect(4, 8, 12, 2, '#6b4720');
	s.save('sign.png');
}

// --- 街灯 ---
{
	const l = new Img(16, 56);
	l.rect(7, 12, 2, 44, '#3c3f4c');
	l.rect(4, 52, 8, 4, '#3c3f4c');
	l.rect(3, 0, 10, 2, '#3c3f4c');
	l.rect(4, 2, 8, 10, '#ffe68a');
	l.rect(6, 4, 4, 6, '#fff7c9');
	l.save('lamp.png');
}

// --- しげみ ---
{
	const b = new Img(32, 16);
	b.rect(4, 4, 24, 12, '#3f9b4b');
	b.rect(0, 8, 32, 8, '#3f9b4b');
	b.rect(8, 0, 12, 6, '#3f9b4b');
	b.rect(10, 2, 8, 4, '#6cc46a');
	b.rect(0, 13, 32, 3, '#2c7a3c');
	b.save('bush.png');
}

console.log('static/assets に書き出しました');
