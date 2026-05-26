import os
import re
import subprocess
import uuid
import hashlib
import mimetypes
from datetime import datetime
from functools import wraps
from pathlib import Path

from flask import (
    Flask, render_template, request, redirect, url_for,
    send_from_directory, make_response, jsonify, session
)
from werkzeug.utils import secure_filename
import sqlite3

app = Flask(__name__)
app.secret_key = 'lan-share-secret-key-change-in-production'

BASE_DIR = Path(__file__).parent
UPLOAD_DIR = BASE_DIR / 'uploads'
DB_PATH = BASE_DIR / 'data' / 'share.db'
SHARED_USERNAME = 'admin'
SHARED_PASSWORD = 'share123'

# thumbnails for images
THUMB_DIR = UPLOAD_DIR / '.thumbnails'
THUMB_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {
    # images
    'jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg',
    # videos
    'mp4', 'webm', 'avi', 'mov', 'mkv', 'flv', 'wmv',
    # audio
    'mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a',
    # documents
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
    'txt', 'md', 'csv', 'json', 'xml', 'html', 'css', 'js',
    'py', 'java', 'cpp', 'c', 'h', 'go', 'rs', 'ts', 'vue',
    # archives
    'zip', 'rar', '7z', 'tar', 'gz', 'bz2',
    # others
    'psd', 'ai', 'epub', 'mobi',
}

MAX_FILE_SIZE = 500 * 1024 * 1024  # 500MB

os.makedirs(BASE_DIR / 'data', exist_ok=True)
os.makedirs(UPLOAD_DIR, exist_ok=True)


def get_db():
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    conn = get_db()
    conn.executescript('''
        CREATE TABLE IF NOT EXISTS files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            uuid TEXT UNIQUE NOT NULL,
            filename TEXT NOT NULL,
            original_name TEXT NOT NULL,
            file_size INTEGER NOT NULL,
            file_type TEXT NOT NULL DEFAULT 'other',
            mime_type TEXT,
            description TEXT DEFAULT '',
            uploader_name TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS text_posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            uuid TEXT UNIQUE NOT NULL,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            description TEXT DEFAULT '',
            author_name TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            target_type TEXT NOT NULL,
            target_uuid TEXT NOT NULL,
            author_name TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE INDEX IF NOT EXISTS idx_files_uuid ON files(uuid);
        CREATE INDEX IF NOT EXISTS idx_text_uuid ON text_posts(uuid);
        CREATE INDEX IF NOT EXISTS idx_comments_target ON comments(target_type, target_uuid);

        CREATE TABLE IF NOT EXISTS device_bindings (
            mac_address TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
    ''')
    conn.commit()
    conn.close()


init_db()


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get('logged_in'):
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated


def get_identity():
    """Get the current user's display identity from cookie or session."""
    identity = request.cookies.get('display_identity', '').strip()
    if not identity:
        identity = session.get('display_identity', 'Anonymous')
    return identity or 'Anonymous'


def get_client_ip():
    """Get the real client IP, considering proxy headers."""
    forwarded = request.headers.get('X-Forwarded-For', '')
    if forwarded:
        return forwarded.split(',')[0].strip()
    return request.remote_addr or '127.0.0.1'


def get_mac_from_ip(ip):
    """Get MAC address from a LAN IP using the ARP table."""
    if ip in ('127.0.0.1', '::1', 'localhost', ''):
        return None
    try:
        result = subprocess.run(
            ['arp', '-a', ip],
            capture_output=True, text=True, timeout=5
        )
        match = re.search(
            r'([0-9A-Fa-f]{2}[-:][0-9A-Fa-f]{2}[-:][0-9A-Fa-f]{2}[-:][0-9A-Fa-f]{2}[-:][0-9A-Fa-f]{2}[-:][0-9A-Fa-f]{2})',
            result.stdout
        )
        if match:
            return match.group(1).replace('-', ':').upper()
    except Exception:
        pass
    return None


def get_file_type_category(filename, mime):
    """Categorize file by extension and mime type."""
    ext = Path(filename).suffix.lower().lstrip('.')
    if ext in ('jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg'):
        return 'image'
    if ext in ('mp4', 'webm', 'avi', 'mov', 'mkv', 'flv', 'wmv'):
        return 'video'
    if ext in ('mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a'):
        return 'audio'
    if ext in ('pdf',):
        return 'pdf'
    if ext in ('txt', 'md', 'csv', 'json', 'xml', 'html', 'css', 'js',
               'py', 'java', 'cpp', 'c', 'h', 'go', 'rs', 'ts', 'vue',
               'ini', 'cfg', 'yaml', 'yml', 'toml'):
        return 'text'
    if ext in ('zip', 'rar', '7z', 'tar', 'gz', 'bz2'):
        return 'archive'
    if ext in ('doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'):
        return 'office'
    return 'other'


def get_file_icon(file_type):
    icons = {
        'image': '🖼️', 'video': '🎬', 'audio': '🎵', 'pdf': '📕',
        'text': '📄', 'archive': '📦', 'office': '📊', 'other': '📎',
    }
    return icons.get(file_type, '📎')


def make_thumbnail(filepath, thumb_path, size=(200, 200)):
    """Create a small thumbnail for images."""
    try:
        from PIL import Image
        img = Image.open(filepath)
        img.thumbnail(size)
        img.save(thumb_path)
        return True
    except Exception:
        return False


# ---- Routes ----

@app.route('/login', methods=['GET', 'POST'])
def login():
    client_ip = get_client_ip()
    client_mac = get_mac_from_ip(client_ip)

    if request.method == 'POST':
        username = request.form.get('username', '')
        password = request.form.get('password', '')
        display_name = request.form.get('display_name', username).strip()

        if username == SHARED_USERNAME and password == SHARED_PASSWORD:
            session['logged_in'] = True
            session['display_identity'] = display_name or username

            # Bind MAC → display_name for future auto-login
            if client_mac:
                conn = get_db()
                conn.execute(
                    'INSERT OR REPLACE INTO device_bindings (mac_address, display_name, updated_at) VALUES (?, ?, datetime(\'now\', \'localtime\'))',
                    (client_mac, display_name or username)
                )
                conn.commit()
                conn.close()

            resp = make_response(redirect(url_for('index')))
            resp.set_cookie('display_identity', display_name or username,
                            max_age=60*60*24*365, httponly=False)
            return resp
        return render_template('login.html', error='用户名或密码错误')

    # GET: auto-login if MAC is already bound
    if client_mac:
        conn = get_db()
        row = conn.execute(
            'SELECT display_name FROM device_bindings WHERE mac_address = ?',
            (client_mac,)
        ).fetchone()
        conn.close()
        if row:
            session['logged_in'] = True
            session['display_identity'] = row['display_name']
            resp = make_response(redirect(url_for('index')))
            resp.set_cookie('display_identity', row['display_name'],
                            max_age=60*60*24*365, httponly=False)
            return resp

    return render_template('login.html')


@app.route('/logout')
def logout():
    session.clear()
    resp = make_response(redirect(url_for('login')))
    resp.delete_cookie('display_identity')
    return resp


@app.route('/set-identity', methods=['POST'])
def set_identity():
    """Change display identity without re-login."""
    data = request.get_json()
    name = data.get('name', '').strip()
    if not name:
        return jsonify({'ok': False, 'error': '名称不能为空'}), 400
    session['display_identity'] = name

    # Also update MAC binding so new identity persists
    client_mac = get_mac_from_ip(get_client_ip())
    if client_mac:
        conn = get_db()
        conn.execute(
            'INSERT OR REPLACE INTO device_bindings (mac_address, display_name, updated_at) VALUES (?, ?, datetime(\'now\', \'localtime\'))',
            (client_mac, name)
        )
        conn.commit()
        conn.close()

    resp = jsonify({'ok': True, 'name': name})
    resp.set_cookie('display_identity', name, max_age=60*60*24*365, httponly=False)
    return resp


@app.route('/')
@login_required
def index():
    identity = get_identity()
    return render_template('index.html', identity=identity)


@app.route('/api/files')
@login_required
def api_files():
    file_type = request.args.get('type', 'all')
    search = request.args.get('search', '').strip()
    page = int(request.args.get('page', 1))
    per_page = 30

    conn = get_db()
    query = 'SELECT * FROM files WHERE 1=1'
    params = []

    if file_type == 'image':
        query += " AND file_type = 'image'"
    elif file_type == 'video':
        query += " AND file_type = 'video'"
    elif file_type == 'audio':
        query += " AND file_type = 'audio'"
    elif file_type == 'document':
        query += " AND file_type IN ('pdf', 'text', 'office', 'other')"

    if search:
        query += ' AND (original_name LIKE ? OR description LIKE ? OR uploader_name LIKE ?)'
        s = f'%{search}%'
        params.extend([s, s, s])

    query += ' ORDER BY created_at DESC'

    # count
    count = conn.execute(
        f'SELECT COUNT(*) FROM ({query})', params
    ).fetchone()[0]

    total_pages = max(1, (count + per_page - 1) // per_page)
    offset = (page - 1) * per_page
    query += ' LIMIT ? OFFSET ?'
    rows = conn.execute(query, params + [per_page, offset]).fetchall()
    conn.close()

    files = [dict(r) for r in rows]

    # add file-type category for display
    for f in files:
        f['category'] = get_file_type_category(f['original_name'], f.get('mime_type', ''))
        f['icon'] = get_file_icon(f['category'])
        f['size_display'] = format_size(f['file_size'])

    return jsonify({
        'files': files,
        'page': page,
        'total_pages': total_pages,
        'total': count,
    })


@app.route('/api/texts')
@login_required
def api_texts():
    search = request.args.get('search', '').strip()
    page = int(request.args.get('page', 1))
    per_page = 20

    conn = get_db()
    query = 'SELECT * FROM text_posts WHERE 1=1'
    params = []

    if search:
        query += ' AND (title LIKE ? OR content LIKE ? OR description LIKE ?)'
        s = f'%{search}%'
        params.extend([s, s, s])

    count = conn.execute(f'SELECT COUNT(*) FROM ({query})', params).fetchone()[0]
    total_pages = max(1, (count + per_page - 1) // per_page)
    offset = (page - 1) * per_page
    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
    rows = conn.execute(query, params + [per_page, offset]).fetchall()
    conn.close()

    texts = [dict(r) for r in rows]
    return jsonify({
        'texts': texts,
        'page': page,
        'total_pages': total_pages,
        'total': count,
    })


@app.route('/api/items')
@login_required
def api_items():
    """Mixed feed of files and texts."""
    search = request.args.get('search', '').strip()
    page = int(request.args.get('page', 1))
    per_page = 30

    conn = get_db()
    items = []

    # get files
    f_query = "SELECT id, uuid, original_name AS title, description, uploader_name AS author_name, created_at, 'file' AS item_type, file_type AS category FROM files WHERE 1=1"
    t_query = "SELECT id, uuid, title, description, author_name, created_at, 'text' AS item_type, 'text' AS category FROM text_posts WHERE 1=1"
    params_f, params_t = [], []

    if search:
        s = f'%{search}%'
        f_query += ' AND (original_name LIKE ? OR description LIKE ? OR uploader_name LIKE ?)'
        params_f.extend([s, s, s])
        t_query += ' AND (title LIKE ? OR content LIKE ? OR description LIKE ?)'
        params_t.extend([s, s, s])

    count = conn.execute(
        f'SELECT COUNT(*) FROM ({f_query})', params_f
    ).fetchone()[0]
    count += conn.execute(
        f'SELECT COUNT(*) FROM ({t_query})', params_t
    ).fetchone()[0]

    total_pages = max(1, (count + per_page - 1) // per_page)
    offset = (page - 1) * per_page // 2  # rough split

    files = conn.execute(
        f_query + ' ORDER BY created_at DESC LIMIT ? OFFSET ?',
        params_f + [per_page, offset]
    ).fetchall()

    texts = conn.execute(
        t_query + ' ORDER BY created_at DESC LIMIT ? OFFSET ?',
        params_t + [per_page, offset]
    ).fetchall()
    conn.close()

    for r in files:
        d = dict(r)
        d['icon'] = get_file_icon(d.get('category', 'other'))
        items.append(d)
    for r in texts:
        d = dict(r)
        d['icon'] = '📝'
        items.append(d)

    items.sort(key=lambda x: x['created_at'], reverse=True)
    items = items[:per_page]

    return jsonify({
        'items': items,
        'page': page,
        'total_pages': total_pages,
        'total': count,
    })


@app.route('/api/upload', methods=['POST'])
@login_required
def api_upload():
    identity = get_identity()
    files = request.files.getlist('files[]')
    description = request.form.get('description', '').strip()
    upload_type = request.form.get('upload_type', 'auto')

    if upload_type == 'text':
        title = request.form.get('title', '').strip()
        content = request.form.get('content', '').strip()
        if not title or not content:
            return jsonify({'ok': False, 'error': '标题和内容不能为空'}), 400

        uid = uuid.uuid4().hex[:12]
        conn = get_db()
        conn.execute(
            'INSERT INTO text_posts (uuid, title, content, description, author_name) VALUES (?, ?, ?, ?, ?)',
            (uid, title, content, description, identity)
        )
        conn.commit()
        conn.close()
        return jsonify({'ok': True, 'uuid': uid, 'type': 'text'})

    if not files or all(not f.filename for f in files):
        return jsonify({'ok': False, 'error': '未选择文件'}), 400

    results = []
    conn = get_db()

    for file in files:
        if not file.filename:
            continue
        original_name = secure_filename(file.filename)
        ext = Path(original_name).suffix.lower().lstrip('.')
        if ext not in ALLOWED_EXTENSIONS and upload_type == 'auto':
            ext_ok = False
            for ae in ALLOWED_EXTENSIONS:
                if original_name.lower().endswith('.' + ae):
                    ext_ok = True
                    ext = ae
                    break
            if not ext_ok:
                results.append({'name': original_name, 'ok': False, 'error': '不支持的文件类型'})
                continue

        uid = uuid.uuid4().hex[:12]
        saved_name = f'{uid}_{original_name}'
        saved_path = UPLOAD_DIR / saved_name

        file.seek(0, 2)
        size = file.tell()
        file.seek(0)
        if size > MAX_FILE_SIZE:
            results.append({'name': original_name, 'ok': False, 'error': '文件超过500MB限制'})
            continue

        file.save(str(saved_path))

        mime = mimetypes.guess_type(original_name)[0]
        category = get_file_type_category(original_name, mime)

        # create thumbnail for images
        if category == 'image':
            thumb_path = THUMB_DIR / f'{uid}.jpg'
            make_thumbnail(saved_path, thumb_path)

        conn.execute(
            'INSERT INTO files (uuid, filename, original_name, file_size, file_type, mime_type, description, uploader_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            (uid, saved_name, original_name, size, category, mime, description, identity)
        )
        results.append({'name': original_name, 'ok': True, 'uuid': uid, 'type': category})

    conn.commit()
    conn.close()
    return jsonify({'ok': True, 'results': results})


@app.route('/api/item/<item_type>/<item_uuid>')
@login_required
def api_item_detail(item_type, item_uuid):
    conn = get_db()
    item = None
    if item_type == 'file':
        row = conn.execute('SELECT * FROM files WHERE uuid = ?', (item_uuid,)).fetchone()
        if row:
            item = dict(row)
            item['category'] = get_file_type_category(item['original_name'], item.get('mime_type', ''))
            item['icon'] = get_file_icon(item['category'])
            item['size_display'] = format_size(item['file_size'])
    elif item_type == 'text':
        row = conn.execute('SELECT * FROM text_posts WHERE uuid = ?', (item_uuid,)).fetchone()
        if row:
            item = dict(row)

    if not item:
        conn.close()
        return jsonify({'ok': False, 'error': 'Not found'}), 404

    comments = conn.execute(
        'SELECT * FROM comments WHERE target_uuid = ? ORDER BY created_at ASC',
        (item_uuid,)
    ).fetchall()
    conn.close()

    item['comments'] = [dict(c) for c in comments]
    item['comment_count'] = len(item['comments'])

    return jsonify({'ok': True, 'item': item})


@app.route('/api/comment', methods=['POST'])
@login_required
def api_comment():
    identity = get_identity()
    data = request.get_json()
    target_type = data.get('target_type', '')
    target_uuid = data.get('target_uuid', '')
    content = data.get('content', '').strip()

    if not target_uuid or not content:
        return jsonify({'ok': False, 'error': '内容不能为空'}), 400

    conn = get_db()
    conn.execute(
        'INSERT INTO comments (target_type, target_uuid, author_name, content) VALUES (?, ?, ?, ?)',
        (target_type, target_uuid, identity, content)
    )
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route('/api/delete', methods=['POST'])
@login_required
def api_delete():
    data = request.get_json()
    item_type = data.get('item_type', '')
    item_uuid = data.get('item_uuid', '')

    conn = get_db()
    if item_type == 'file':
        row = conn.execute('SELECT * FROM files WHERE uuid = ?', (item_uuid,)).fetchone()
        if row:
            filepath = UPLOAD_DIR / row['filename']
            if filepath.exists():
                filepath.unlink()
            thumb = THUMB_DIR / f'{item_uuid}.jpg'
            if thumb.exists():
                thumb.unlink()
        conn.execute('DELETE FROM files WHERE uuid = ?', (item_uuid,))
    elif item_type == 'text':
        conn.execute('DELETE FROM text_posts WHERE uuid = ?', (item_uuid,))

    conn.execute('DELETE FROM comments WHERE target_uuid = ?', (item_uuid,))
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route('/api/update-description', methods=['POST'])
@login_required
def api_update_description():
    data = request.get_json()
    item_type = data.get('item_type', '')
    item_uuid = data.get('item_uuid', '')
    description = data.get('description', '').strip()

    conn = get_db()
    if item_type == 'file':
        conn.execute('UPDATE files SET description = ? WHERE uuid = ?', (description, item_uuid))
    elif item_type == 'text':
        conn.execute('UPDATE text_posts SET description = ? WHERE uuid = ?', (description, item_uuid))
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route('/uploads/<path:filename>')
@login_required
def serve_upload(filename):
    return send_from_directory(str(UPLOAD_DIR), filename)


@app.route('/thumbnails/<path:filename>')
@login_required
def serve_thumbnail(filename):
    return send_from_directory(str(THUMB_DIR), filename)


def format_size(size_bytes):
    if size_bytes < 1024:
        return f'{size_bytes} B'
    elif size_bytes < 1024 * 1024:
        return f'{size_bytes / 1024:.1f} KB'
    elif size_bytes < 1024 * 1024 * 1024:
        return f'{size_bytes / (1024*1024):.1f} MB'
    return f'{size_bytes / (1024*1024*1024):.2f} GB'


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=8080, debug=True)
