import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const dataDir = process.env.DATA_DIR || fileURLToPath(new URL('./data', import.meta.url));
const port = Number(process.env.PORT || 3000);
const publicDir = new URL('./public/', import.meta.url);
const kinds = new Set(['login', 'server', 'key', 'note']);
const files = new Map([
    ['/', 'text/html; charset=utf-8'],
    ['/app.js', 'text/javascript; charset=utf-8'],
    ['/styles.css', 'text/css; charset=utf-8'],
    ['/assets/icons.css', 'text/css; charset=utf-8'],
    ['/assets/icons.woff2', 'font/woff2'],
    ['/assets/geist.woff2', 'font/woff2'],
    ['/assets/geist-ext.woff2', 'font/woff2'],
    ['/assets/instrument.woff2', 'font/woff2'],
    ['/assets/instrument-ext.woff2', 'font/woff2'],
    ['/assets/instrument-sans.woff2', 'font/woff2'],
    ['/assets/instrument-sans-ext.woff2', 'font/woff2']
]);

await mkdir(dataDir, { recursive: true });
const db = new DatabaseSync(join(dataDir, 'keys.sqlite'));
db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS records (
        id TEXT PRIMARY KEY,
        details TEXT NOT NULL,
        favorite INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    ) STRICT;
`);

const all = db.prepare('SELECT * FROM records ORDER BY updated_at DESC, id');
const get = db.prepare('SELECT * FROM records WHERE id = ?');
const insert = db.prepare('INSERT INTO records (id, details, created_at, updated_at) VALUES (?, ?, ?, ?)');
const replace = db.prepare(`
    UPDATE records SET details = ?, updated_at = ?, revision = revision + 1
    WHERE id = ? AND revision = ?
`);
const favorite = db.prepare('UPDATE records SET favorite = ? WHERE id = ?');
const remove = db.prepare('DELETE FROM records WHERE id = ?');

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function json(response, status, value) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(value));
}

async function readJson(request) {
    if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        throw new RequestError(415, 'Kayıt bilgileri JSON biçiminde olmalı.');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        size += chunk.length;
        if (size > 1_000_000) throw new RequestError(413, 'Kayıt bu form için çok büyük.');
        chunks.push(chunk);
    }
    try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
        return value;
    } catch {
        throw new RequestError(400, 'Kayıt bilgileri okunamadı.');
    }
}

function field(value, max, trim = true) {
    if (typeof value !== 'string') return '';
    if (value.length > max) throw new RequestError(400, 'Bir alan izin verilen uzunluğu aşıyor.');
    return trim ? value.trim() : value;
}

function normalizeLink(value) {
    const raw = field(value?.url, 2048);
    if (!raw) return null;
    let link;
    try {
        if (/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^\w[^/:]*:\d+(?:[/?#]|$)/.test(raw)) {
            link = new URL(raw);
        } else {
            link = new URL('https://' + raw);
        }
    } catch {
        throw new RequestError(400, 'Link adresini kontrol et.');
    }
    if (!['https:', 'http:', 'ssh:'].includes(link.protocol) || !link.hostname) {
        throw new RequestError(400, 'HTTP, HTTPS veya SSH adresi gir.');
    }
    return { label: field(value.label, 100), url: link.href };
}

function details(value) {
    const title = field(value.title, 180);
    if (!title || !kinds.has(value.kind)) throw new RequestError(400, 'Bir başlık ve kategori seç.');
    const links = Array.isArray(value.links) ? value.links : [];
    if (links.length > 12) throw new RequestError(400, 'Bir kayda en fazla 12 link eklenebilir.');
    const portValue = field(value.port, 5);
    if (portValue && (!/^\d+$/.test(portValue) || Number(portValue) < 1 || Number(portValue) > 65535)) {
        throw new RequestError(400, 'Port 1 ile 65535 arasında olmalı.');
    }
    return {
        title,
        kind: value.kind,
        username: field(value.username, 300),
        secret: field(value.secret, 64_000, false),
        sshKey: field(value.sshKey, 64_000, false),
        sshKeyPath: field(value.sshKeyPath, 1500),
        sshHostFingerprint: field(value.sshHostFingerprint, 200),
        host: field(value.host, 500),
        port: portValue,
        links: links.map(normalizeLink).filter(Boolean),
        notes: field(value.notes, 64_000),
        tags: [...new Set((Array.isArray(value.tags) ? value.tags : []).map((tag) => field(tag, 60)).filter(Boolean))].slice(0, 20)
    };
}

function record(row) {
    return {
        ...JSON.parse(row.details),
        id: row.id,
        favorite: Boolean(row.favorite),
        revision: row.revision,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

const server = createServer(async (request, response) => {
    try {
        const path = new URL(request.url, 'http://localhost').pathname;
        const { method } = request;

        if (method === 'GET' && path === '/api/health') return json(response, 200, { ok: true });
        if (path === '/api/records') {
            if (method === 'GET') return json(response, 200, all.all().map(record));
            if (method === 'POST') {
                const value = details(await readJson(request));
                const id = randomUUID();
                const now = new Date().toISOString();
                insert.run(id, JSON.stringify(value), now, now);
                return json(response, 201, record(get.get(id)));
            }
        }

        const match = path.match(/^\/api\/records\/([a-f\d-]{36})$/);
        if (match && ['PUT', 'PATCH', 'DELETE'].includes(method)) {
            const id = match[1];
            if (method === 'PUT') {
                const value = await readJson(request);
                const previous = get.get(id);
                if (!previous) throw new RequestError(404, 'Kayıt bulunamadı.');
                const next = details(value);
                const savedDetails = JSON.parse(previous.details);
                for (const fieldName of ['sshKey', 'sshKeyPath', 'sshHostFingerprint']) {
                    if (!Object.hasOwn(value, fieldName)) next[fieldName] = savedDetails[fieldName] || '';
                }
                const updated = replace.run(JSON.stringify(next), new Date().toISOString(), id, Number(value.revision) || 0);
                if (!updated.changes) {
                    throw new RequestError(409, 'Kayıt başka bir sekmede değişti. Güncel kaydı tekrar aç.');
                }
                return json(response, 200, record(get.get(id)));
            }
            if (method === 'PATCH') {
                const value = await readJson(request);
                if (typeof value.favorite !== 'boolean') throw new RequestError(400, 'Favori değeri geçersiz.');
                if (!favorite.run(Number(value.favorite), id).changes) throw new RequestError(404, 'Kayıt bulunamadı.');
                return json(response, 200, record(get.get(id)));
            }
            if (!remove.run(id).changes) throw new RequestError(404, 'Kayıt bulunamadı.');
            response.writeHead(204).end();
            return;
        }

        if (method === 'GET' && path === '/favicon.ico') {
            response.writeHead(204).end();
            return;
        }
        if (method === 'GET' && files.has(path)) {
            const file = await readFile(new URL(path === '/' ? 'index.html' : path.slice(1), publicDir));
            response.writeHead(200, { 'Content-Type': files.get(path) }).end(file);
            return;
        }
        return json(response, 404, { error: 'Sayfa bulunamadı.' });
    } catch (error) {
        if (error instanceof RequestError) return json(response, error.status, { error: error.message });
        console.error('Keys alınan isteği tamamlayamadı.', error.code || error.name);
        if (!response.headersSent) return json(response, 500, { error: 'İşlem tamamlanamadı. Yeniden dene.' });
        response.end();
    }
});

server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Keys ' + port + ' portunda hazır.'));

