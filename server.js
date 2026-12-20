// APEX CLASH — Lightweight Ephemeral Session & Room Server
// Uses volatile in-memory Maps (NO heavy database, NO disk writes).
// Automatically assigns a hidden 16-digit backend session code per connected player.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const ROOM_TTL_MS = 90_000; // Auto-purge idle/finished rooms from RAM after 90s

// Lightweight ephemeral in-memory stores — NO heavy database, NO disk writes!
const rooms = new Map();
const sessions = new Map(); // Hidden backend-only 16-digit player session codes
const matchQueue = [];

function generateSessionCode16() {
  let code = '';
  for (let i = 0; i < 16; i++) code += String(crypto.randomInt(10));
  return sessions.has(code) ? generateSessionCode16() : code;
}

function generateRandomRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) id += chars[crypto.randomInt(chars.length)];
  return rooms.has(id) ? generateRandomRoomId() : id;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function getOrCreateRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      createdAt: Date.now(),
      p1: null,
      p2: null,
      ttlTimer: null,
    };
    rooms.set(roomId, room);
  }
  resetRoomTTL(room);
  return room;
}

function resetRoomTTL(room) {
  if (room.ttlTimer) clearTimeout(room.ttlTimer);
  room.ttlTimer = setTimeout(() => wipeRoom(room.id, 'TTL EXPIRED — AUTO-PURGED'), ROOM_TTL_MS);
}

function wipeRoom(roomId, reason = 'ROOM WIPED') {
  const room = rooms.get(roomId);
  if (!room) return;
  if (room.ttlTimer) clearTimeout(room.ttlTimer);
  const notice = JSON.stringify({ type: 'room_wiped', reason });
  [room.p1, room.p2].forEach((sock) => {
    if (sock && !sock.destroyed) {
      wsSend(sock, notice);
    }
  });
  rooms.delete(roomId);
}

// Minimal RFC 6455 WebSocket helpers
function wsSend(socket, text) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text frame
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function parseWsFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    const masked = (buffer[offset + 1] & 0x80) !== 0;
    let payloadLen = buffer[offset + 1] & 0x7f;
    let pos = offset + 2;

    if (payloadLen === 126) {
      if (pos + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (payloadLen === 127) {
      if (pos + 8 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }

    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + payloadLen > buffer.length) break;

    let payload = buffer.subarray(pos + maskLen, pos + maskLen + payloadLen);
    if (masked) {
      const mask = buffer.subarray(pos, pos + 4);
      const decoded = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i++) decoded[i] = payload[i] ^ mask[i % 4];
      payload = decoded;
    }

    offset = pos + maskLen + payloadLen;
    if (opcode === 0x08) messages.push({ close: true });
    else if (opcode === 0x01) messages.push({ text: payload.toString('utf8') });
  }
  return { messages, remaining: buffer.subarray(offset) };
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // Live ephemeral health & RAM stats endpoint (handy for judges!)
  if (parsed.pathname === '/api/ram') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      database: 'LIGHTWEIGHT_SESSION_DB',
      activeSessions: sessions.size,
      activeRooms: rooms.size,
      heapUsedBytes: process.memoryUsage().heapUsed,
    }));
    return;
  }

  let filePath = parsed.pathname === '/' ? '/index.html' : decodeURIComponent(parsed.pathname);
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(ROOT, filePath);

  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.jpg' || ext === '.png' ? 'public, max-age=3600' : 'no-store',
    });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (parsed.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const isMatchmake = parsed.searchParams.get('matchmake') === '1';

  // Auto-generate hidden 16-digit backend-only player session code (never sent to client)
  const sessionId = generateSessionCode16();
  socket._sessionId = sessionId;
  sessions.set(sessionId, {
    id: sessionId,
    name: null,
    roomId: null,
    createdAt: Date.now(),
  });

  const getPeer = () => {
    const r = socket._apexRoom;
    if (!r) return null;
    return socket._apexRole === 'p1' ? r.p2 : r.p1;
  };

  const assignToRoom = (targetSock, room, role, randomMatch = false) => {
    targetSock._apexRoom = room;
    targetSock._apexRole = role;
    if (role === 'p1') room.p1 = targetSock;
    else room.p2 = targetSock;
    const peer = role === 'p1' ? room.p2 : room.p1;
    wsSend(targetSock, JSON.stringify({
      type: 'room_assigned',
      roomId: room.id,
      role,
      ttl: Math.round(ROOM_TTL_MS / 1000),
      peerConnected: !!peer,
      randomMatch,
    }));
  };

  if (isMatchmake) {
    // Prune any disconnected sockets from the waiting queue
    while (matchQueue.length > 0 && matchQueue[0].destroyed) {
      matchQueue.shift();
    }
    const waiting = matchQueue.shift();
    if (waiting && !waiting.destroyed) {
      const roomId = generateRandomRoomId();
      const room = getOrCreateRoom(roomId);
      assignToRoom(waiting, room, 'p1', true);
      assignToRoom(socket, room, 'p2', true);
      wsSend(waiting, JSON.stringify({ type: 'peer_joined', role: 'p2', randomMatch: true }));
    } else {
      matchQueue.push(socket);
      wsSend(socket, JSON.stringify({ type: 'matchmaking_waiting' }));
    }
  } else {
    const roomId = (parsed.searchParams.get('room') || '').toUpperCase().slice(0, 12);
    const joinOnly = parsed.searchParams.get('joinOnly') === '1' || parsed.searchParams.get('role') === 'p2';
    let room;
    let role = 'p1';
    if (joinOnly) {
      room = rooms.get(roomId);
      if (!room || !room.p1) {
        wsSend(socket, JSON.stringify({ type: 'room_error', reason: 'INVALID OR EXPIRED ROOM CODE' }));
        socket.end();
        return;
      }
      if (room.p2) {
        wsSend(socket, JSON.stringify({ type: 'room_error', reason: 'ROOM IS FULL (1V1 ONLY)' }));
        socket.end();
        return;
      }
      role = 'p2';
    } else {
      room = getOrCreateRoom(roomId || 'APEX');
      if (!room.p1) {
        role = 'p1';
      } else if (!room.p2) {
        role = 'p2';
      } else {
        wsSend(socket, JSON.stringify({ type: 'room_error', reason: 'ROOM FULL (1V1 ONLY)' }));
        socket.end();
        return;
      }
    }
    assignToRoom(socket, room, role, false);
    const peer = getPeer();
    if (peer) {
      wsSend(peer, JSON.stringify({ type: 'peer_joined', role }));
    }
  }

  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const { messages, remaining } = parseWsFrames(buf);
    buf = remaining;
    for (const m of messages) {
      if (m.close) {
        socket.end();
        return;
      }
      if (!m.text) continue;
      let parsedMsg;
      try { parsedMsg = JSON.parse(m.text); } catch { continue; }
      const room = socket._apexRoom;
      if (parsedMsg.type === 'set_name') {
        const cleanName = String(parsedMsg.name || '').trim().slice(0, 16);
        const sess = sessions.get(socket._sessionId);
        if (sess) sess.name = cleanName || null;
        continue;
      }
      if (!room) continue;
      resetRoomTTL(room);
      if (parsedMsg.type === 'ping') {
        continue;
      }
      if (parsedMsg.type === 'wipe') {
        wipeRoom(room.id, parsedMsg.reason || 'MATCH COMPLETE — WIPED');
        return;
      }
      if (parsedMsg.type === 'relay') {
        const target = getPeer();
        if (target) wsSend(target, m.text);
      }
    }
  });

  socket.on('close', () => {
    // Close & purge the player's hidden 16-digit backend session code on disconnect
    if (socket._sessionId) {
      sessions.delete(socket._sessionId);
    }

    const qIdx = matchQueue.indexOf(socket);
    if (qIdx !== -1) matchQueue.splice(qIdx, 1);

    const room = socket._apexRoom;
    const role = socket._apexRole;
    if (!room) return;
    if (role === 'p1' && room.p1 === socket) room.p1 = null;
    if (role === 'p2' && room.p2 === socket) room.p2 = null;
    const other = getPeer();
    if (other) {
      wsSend(other, JSON.stringify({ type: 'peer_left', role }));
    } else {
      wipeRoom(room.id, 'BOTH PLAYERS LEFT — ZERO TRACE');
    }
  });

  socket.on('error', () => {
    socket.destroy();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n⚡ APEX CLASH — Lightweight Session Server running:`);
  console.log(`   Local:   http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`   Network: http://${net.address}:${PORT}  (open this on your phone / 2nd device!)`);
      }
    }
  }
  console.log(`🧠 Storage: Volatile RAM Maps ONLY • Auto TTL Purge: ${ROOM_TTL_MS / 1000}s\n`);
});
