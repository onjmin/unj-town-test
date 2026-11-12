// うんJタウンの同期サーバー（Koyeb で動かす想定）。
// 位置とチャットを同じ箱庭の人へ中継するだけで、何も保存しない。
import { createServer } from 'node:http';
import { Server } from 'socket.io';

const PORT = Number(process.env.PORT) || 3001;
// 例: CORS_ORIGIN="https://example.netlify.app,http://localhost:5173"
const ORIGIN = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) : '*';

const TOWN_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const AVATAR_PREFIX = 'data:image/png;base64,';
const MAX_AVATAR = 70_000; // 48KB の PNG を base64 にした長さより少し上
const MAX_CHAT = 140;
const MAX_ROOM = 50;

const http = createServer((req, res) => {
	// Koyeb のヘルスチェック用
	res.writeHead(200, { 'content-type': 'text/plain' });
	res.end('ok');
});

const io = new Server(http, { cors: { origin: ORIGIN }, maxHttpBufferSize: 100_000 });

/** @type {Map<string, {id:string,name:string,x:number,y:number,dir:number,avatar:string|null,town:string,chatAt:number}>} */
const players = new Map();

const int = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);
const pub = ({ id, name, x, y, dir, avatar }) => ({ id, name, x, y, dir, avatar });

io.on('connection', (socket) => {
	const leave = () => {
		const p = players.get(socket.id);
		if (!p) return;
		players.delete(socket.id);
		socket.leave(p.town);
		socket.to(p.town).emit('peer:leave', socket.id);
	};

	socket.on('join', (info, ack) => {
		leave();
		if (!info || typeof info !== 'object' || typeof info.town !== 'string' || !TOWN_ID.test(info.town)) return;
		if ((io.sockets.adapter.rooms.get(info.town)?.size ?? 0) >= MAX_ROOM) {
			if (typeof ack === 'function') ack([]);
			return;
		}
		const avatar =
			typeof info.avatar === 'string' && info.avatar.startsWith(AVATAR_PREFIX) && info.avatar.length <= MAX_AVATAR
				? info.avatar
				: null;
		const p = {
			id: socket.id,
			name: (typeof info.name === 'string' && info.name.trim().slice(0, 16)) || '名無し',
			x: int(info.x, 0, 4800),
			y: int(info.y, 0, 288),
			dir: info.dir < 0 ? -1 : 1,
			avatar,
			town: info.town,
			chatAt: 0
		};
		const others = [...players.values()].filter((o) => o.town === p.town).map(pub);
		players.set(socket.id, p);
		socket.join(p.town);
		socket.to(p.town).emit('peer:join', pub(p));
		if (typeof ack === 'function') ack(others);
	});

	socket.on('move', (x, y, dir) => {
		const p = players.get(socket.id);
		if (!p) return;
		p.x = int(x, 0, 4800);
		p.y = int(y, 0, 288);
		p.dir = dir < 0 ? -1 : 1;
		socket.to(p.town).volatile.emit('peer:move', p.id, p.x, p.y, p.dir);
	});

	socket.on('chat', (text) => {
		const p = players.get(socket.id);
		if (!p || typeof text !== 'string') return;
		const now = Date.now();
		if (now - p.chatAt < 500) return; // 連投よけ
		const body = text.trim().slice(0, MAX_CHAT);
		if (!body) return;
		p.chatAt = now;
		socket.to(p.town).emit('chat', p.id, p.name, body);
	});

	socket.on('disconnect', leave);
});

http.listen(PORT, () => console.log(`unj-town server :${PORT}`));
