const crypto = require('node:crypto');

class SimpleWebSocketHub {
  constructor() {
    this.clients = new Set();
  }

  attach(server) {
    server.on('upgrade', (req, socket) => {
      if (req.url !== '/ws' && req.url !== '/') {
        socket.destroy();
        return;
      }
      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.destroy();
        return;
      }

      const acceptKey = crypto
        .createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${acceptKey}`,
          '\r\n',
        ].join('\r\n')
      );

      this.clients.add(socket);
      socket.on('data', (buf) => {
        if (buf.length < 2) return;
        const opcode = buf[0] & 0x0f;
        if (opcode === 0x8) {
          this.clients.delete(socket);
          socket.end();
        } else if (opcode === 0x9) {
          socket.write(Buffer.from([0x8a, 0x00]));
        }
      });

      const cleanup = () => this.clients.delete(socket);
      socket.on('close', cleanup);
      socket.on('error', cleanup);
    });
  }

  broadcast(type, data) {
    if (this.clients.size === 0) return;
    const payload = Buffer.from(JSON.stringify({ type, data }), 'utf8');
    const frame = encodeTextFrame(payload);
    for (const client of this.clients) {
      if (!client.destroyed) client.write(frame);
      else this.clients.delete(client);
    }
  }
}

function encodeTextFrame(payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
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
  return Buffer.concat([header, payload]);
}

module.exports = { SimpleWebSocketHub };
