// LAN Share - Main Frontend
let currentTab = 'all';
let currentPage = 1;
let currentSearch = '';

document.addEventListener('DOMContentLoaded', () => {
    initUploadZone();
    initNavTabs();
    initSearch();
    initModals();
    initIdentitySwitch();
    initTextPost();
    loadItems();
});

// === Upload Zone ===
function initUploadZone() {
    const zone = document.getElementById('upload-zone');
    const input = document.getElementById('file-input');
    const form = document.getElementById('upload-form');
    const fileList = document.getElementById('file-list');
    let selectedFiles = [];

    zone.addEventListener('click', () => input.click());

    zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('drag-over');
    });

    zone.addEventListener('dragleave', () => {
        zone.classList.remove('drag-over');
    });

    zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('drag-over');
        addFiles(Array.from(e.dataTransfer.files));
    });

    input.addEventListener('change', () => {
        addFiles(Array.from(input.files));
    });

    function addFiles(files) {
        for (const f of files) {
            if (!selectedFiles.find(sf => sf.name === f.name && sf.size === f.size)) {
                selectedFiles.push(f);
            }
        }
        renderFileList();
    }

    function renderFileList() {
        fileList.innerHTML = selectedFiles.map((f, i) => `
            <div class="file-preview-item">
                <span>📎 ${f.name} (${formatSize(f.size)})</span>
                <span class="remove-file" data-idx="${i}">×</span>
            </div>
        `).join('');

        fileList.querySelectorAll('.remove-file').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedFiles.splice(parseInt(btn.dataset.idx), 1);
                renderFileList();
            });
        });
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (selectedFiles.length === 0) {
            showToast('请选择文件', 'error');
            return;
        }

        const fd = new FormData();
        fd.append('upload_type', 'auto');
        selectedFiles.forEach(f => fd.append('files[]', f));
        fd.append('description', form.querySelector('[name="description"]').value);

        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.textContent = '上传中...';

        try {
            const resp = await fetch('/api/upload', { method: 'POST', body: fd });
            const data = await resp.json();
            if (data.ok) {
                let msg = `成功上传 ${data.results.filter(r => r.ok).length} 个文件`;
                const errs = data.results.filter(r => !r.ok);
                if (errs.length) msg += `，${errs.length} 个失败`;
                showToast(msg, 'success');
                selectedFiles = [];
                renderFileList();
                form.querySelector('[name="description"]').value = '';
                form.reset();
                loadItems();
            } else {
                showToast(data.error || '上传失败', 'error');
            }
        } catch (err) {
            showToast('网络错误', 'error');
        }
        btn.disabled = false;
        btn.textContent = '⬆️ 上传';
    });
}

// === Navigation Tabs ===
function initNavTabs() {
    document.querySelectorAll('.nav-link[data-tab]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
            link.classList.add('active');
            currentTab = link.dataset.tab;
            currentPage = 1;
            loadItems();
            updateTitle();
            // Update URL
            const url = new URL(window.location);
            url.searchParams.set('tab', currentTab);
            window.history.pushState({}, '', url);
        });
    });

    // Restore tab from URL
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab')) {
        currentTab = params.get('tab');
        document.querySelectorAll('.nav-link').forEach(l => {
            l.classList.toggle('active', l.dataset.tab === currentTab);
        });
        updateTitle();
    }
}

function updateTitle() {
    const titles = {
        all: '📋 全部内容', image: '🖼️ 图片', video: '🎬 视频',
        audio: '🎵 音频', document: '📄 文档', text: '📝 文字',
    };
    document.getElementById('content-title').textContent = titles[currentTab] || '📋 全部内容';
}

// === Search ===
function initSearch() {
    const input = document.getElementById('search-input');
    let timer;
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            currentSearch = input.value.trim();
            currentPage = 1;
            loadItems();
        }, 300);
    });
}

// === Load Items ===
async function loadItems() {
    const grid = document.getElementById('items-grid');
    grid.innerHTML = '<div class="loading">加载中...</div>';

    try {
        let url;
        if (currentTab === 'text') {
            url = `/api/texts?page=${currentPage}&search=${encodeURIComponent(currentSearch)}`;
        } else if (currentTab === 'all') {
            url = `/api/items?page=${currentPage}&search=${encodeURIComponent(currentSearch)}`;
        } else {
            url = `/api/files?type=${currentTab}&page=${currentPage}&search=${encodeURIComponent(currentSearch)}`;
        }

        const resp = await fetch(url);
        const data = await resp.json();

        const items = data.items || data.files || data.texts || [];
        renderItems(items);
        renderPagination(data.page, data.total_pages);
    } catch (err) {
        grid.innerHTML = '<div class="loading">加载失败，请重试</div>';
    }
}

function renderItems(items) {
    const grid = document.getElementById('items-grid');
    if (items.length === 0) {
        grid.innerHTML = '<div class="loading">暂无内容，快来分享吧 🎉</div>';
        return;
    }

    grid.innerHTML = items.map(item => {
        const isText = item.item_type === 'text';
        const uuid = item.uuid;
        const title = item.title || item.original_name || '未知';
        const description = item.description || '';
        const author = item.author_name || item.uploader_name || '';
        const time = formatTime(item.created_at);
        const icon = item.icon || '📎';
        const category = item.category || item.file_type || 'other';

        if (isText) {
            return `
            <div class="item-card text-card" onclick="openDetail('text', '${uuid}')">
                <div class="item-thumb">
                    <div style="font-weight:600;font-size:14px;margin-bottom:4px;">${escHtml(title)}</div>
                    <div class="text-preview">${escHtml(item.content || '').substring(0, 120)}</div>
                </div>
                <div class="item-info">
                    <div class="item-name">📝 ${escHtml(title)}</div>
                    <div class="item-meta">
                        <span>${author}</span>
                        <span>${time}</span>
                    </div>
                </div>
            </div>`;
        }

        // File card
        let thumbHtml = '';
        if (category === 'image') {
            thumbHtml = `<img src="/uploads/${escAttr(item.filename)}" alt="${escHtml(title)}" loading="lazy">`;
        } else if (category === 'video') {
            thumbHtml = `<div class="video-thumb"><video src="/uploads/${escAttr(item.filename)}" preload="metadata"></video></div>`;
        } else {
            thumbHtml = `<div class="item-icon">${icon}</div>`;
        }

        return `
        <div class="item-card" onclick="openDetail('file', '${uuid}')">
            <div class="item-thumb">${thumbHtml}</div>
            <div class="item-info">
                <div class="item-name">${escHtml(title)}</div>
                <div class="item-meta">
                    <span>${author}</span>
                    <span>${item.size_display || ''}</span>
                </div>
                <div class="item-meta" style="margin-top:2px;">
                    <span>${time}</span>
                </div>
            </div>
            ${category === 'video' ? '<div class="item-badge">🎬 视频</div>' : ''}
        </div>`;
    }).join('');
}

function renderPagination(page, totalPages) {
    if (totalPages <= 1) {
        document.getElementById('pagination-top').innerHTML = '';
        document.getElementById('pagination-bottom').innerHTML = '';
        return;
    }

    const html = (p) => {
        const prevDisabled = p <= 1 ? 'disabled' : '';
        const nextDisabled = p >= totalPages ? 'disabled' : '';
        return `
            <button ${prevDisabled} onclick="goPage(${p - 1})">上一页</button>
            <span class="page-info">第 ${p} / ${totalPages} 页</span>
            <button ${nextDisabled} onclick="goPage(${p + 1})">下一页</button>
        `;
    };

    document.getElementById('pagination-top').innerHTML = html(page);
    document.getElementById('pagination-bottom').innerHTML = html(page);
}

function goPage(p) {
    currentPage = p;
    loadItems();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// === Detail Modal ===
async function openDetail(itemType, uuid) {
    const modal = document.getElementById('detail-modal');
    const body = document.getElementById('modal-body');
    const title = document.getElementById('modal-title');
    const footer = document.getElementById('modal-footer');

    title.textContent = '加载中...';
    body.innerHTML = '<div class="loading">加载中...</div>';
    footer.innerHTML = '';
    modal.classList.add('show');

    try {
        const resp = await fetch(`/api/item/${itemType}/${uuid}`);
        const data = await resp.json();
        if (!data.ok) {
            body.innerHTML = '<div class="loading">未找到内容</div>';
            return;
        }

        const item = data.item;
        title.textContent = item.title || item.original_name;

        let previewHtml = '';
        const cat = item.category || '';
        const fname = item.filename;

        if (cat === 'image') {
            previewHtml = `<img src="/uploads/${escAttr(fname)}" alt="${escHtml(item.original_name)}">`;
        } else if (cat === 'video') {
            previewHtml = `<video src="/uploads/${escAttr(fname)}" controls autoplay style="max-width:100%;max-height:400px;"></video>`;
        } else if (cat === 'audio') {
            previewHtml = `<audio src="/uploads/${escAttr(fname)}" controls style="width:100%;margin:20px 0;"></audio>`;
        } else if (itemType === 'text') {
            previewHtml = `<div class="text-content">${linkify(escHtml(item.content || ''))}</div>`;
        } else {
            previewHtml = `
                <div style="padding:40px;text-align:center;">
                    <div style="font-size:64px;">${escHtml(item.icon || '📎')}</div>
                    <p style="margin-top:12px;">${escHtml(item.original_name || '')}</p>
                    <a href="/uploads/${escAttr(fname)}" class="btn btn-primary" style="margin-top:12px;" download>
                        ⬇️ 下载文件
                    </a>
                </div>`;
        }

        const canDownload = itemType === 'file' && cat !== 'image' && cat !== 'video' && cat !== 'audio';

        body.innerHTML = `
            <div class="detail-header">
                <div class="detail-icon">${escHtml(item.icon || '📎')}</div>
                <div>
                    <h3 style="font-size:16px;">${escHtml(title.textContent)}</h3>
                    <div style="font-size:12px;color:var(--text-secondary);">
                        ${escHtml(item.author_name || item.uploader_name || '')} ·
                        ${formatTime(item.created_at)}
                        ${item.file_size ? ' · ' + formatSize(item.file_size) : ''}
                    </div>
                </div>
            </div>

            ${previewHtml ? `<div class="detail-preview">${previewHtml}</div>` : ''}

            ${canDownload ? `
                <div style="text-align:center;margin-bottom:12px;">
                    <a href="/uploads/${escAttr(fname)}" class="btn btn-primary" download>
                        ⬇️ 下载 ${escHtml(item.original_name || '')}
                    </a>
                </div>
            ` : ''}

            <div class="detail-description" id="desc-display">
                ${item.description
                    ? `<span id="desc-text">📝 ${escHtml(item.description)}</span>
                       <button class="btn btn-sm btn-outline" onclick="editDescription('${itemType}', '${uuid}')" style="margin-left:8px;">编辑</button>`
                    : `<span id="desc-text" style="color:var(--text-secondary);">暂无备注</span>
                       <button class="btn btn-sm btn-outline" onclick="editDescription('${itemType}', '${uuid}')" style="margin-left:8px;">添加备注</button>`
                }
            </div>

            <div class="detail-actions">
                <button class="btn btn-outline btn-sm" onclick="copyShareLink('${itemType}', '${uuid}')">
                    🔗 复制链接
                </button>
                <button class="btn btn-danger btn-sm" onclick="deleteItem('${itemType}', '${uuid}')">
                    🗑️ 删除
                </button>
            </div>

            <div class="comments-section">
                <h4>💬 评论 (${item.comment_count || 0})</h4>
                <div id="comments-list">
                    ${(item.comments || []).map(c => `
                        <div class="comment-item">
                            <span class="comment-author">${escHtml(c.author_name)}</span>
                            <span class="comment-time">${formatTime(c.created_at)}</span>
                            <div class="comment-content">${escHtml(c.content)}</div>
                        </div>
                    `).join('')}
                </div>
                <div class="comment-form">
                    <input type="text" id="comment-input" placeholder="添加评论...">
                    <button class="btn btn-primary btn-sm" onclick="addComment('${itemType}', '${uuid}')">发送</button>
                </div>
            </div>
        `;

        // Footer with close button
        footer.innerHTML = `
            <button class="btn btn-outline" onclick="closeModal('detail-modal')">关闭</button>
            ${itemType === 'file' ? `
                <a href="/uploads/${escAttr(fname)}" class="btn btn-primary" download
                   style="margin-left:8px;">⬇️ 下载文件</a>
            ` : ''}
        `;
    } catch (err) {
        body.innerHTML = '<div class="loading">加载失败</div>';
    }
}

// === Description Edit ===
function editDescription(itemType, uuid) {
    const display = document.getElementById('desc-display');
    const currentText = (display.querySelector('#desc-text') || {}).textContent || '';
    const desc = currentText.replace('📝 ', '').replace('暂无备注', '');

    display.innerHTML = `
        <div class="description-edit">
            <input type="text" id="desc-edit-input" value="${escAttr(desc)}"
                   placeholder="添加备注描述...">
            <button class="btn btn-primary btn-sm" onclick="saveDescription('${itemType}', '${uuid}')">保存</button>
            <button class="btn btn-outline btn-sm" onclick="openDetail('${itemType}', '${uuid}')">取消</button>
        </div>
    `;
    document.getElementById('desc-edit-input').focus();
}

async function saveDescription(itemType, uuid) {
    const desc = document.getElementById('desc-edit-input').value.trim();
    try {
        const resp = await fetch('/api/update-description', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item_type: itemType, item_uuid: uuid, description: desc }),
        });
        const data = await resp.json();
        if (data.ok) {
            showToast('备注已更新', 'success');
            openDetail(itemType, uuid);
        }
    } catch (err) {
        showToast('更新失败', 'error');
    }
}

// === Comments ===
async function addComment(itemType, uuid) {
    const input = document.getElementById('comment-input');
    const content = input.value.trim();
    if (!content) return;

    try {
        const resp = await fetch('/api/comment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target_type: itemType, target_uuid: uuid, content }),
        });
        const data = await resp.json();
        if (data.ok) {
            input.value = '';
            openDetail(itemType, uuid);
        }
    } catch (err) {
        showToast('评论失败', 'error');
    }
}

// === Delete ===
async function deleteItem(itemType, uuid) {
    if (!confirm('确定要删除吗？此操作不可撤销。')) return;

    try {
        const resp = await fetch('/api/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item_type: itemType, item_uuid: uuid }),
        });
        const data = await resp.json();
        if (data.ok) {
            closeModal('detail-modal');
            loadItems();
            showToast('已删除', 'success');
        }
    } catch (err) {
        showToast('删除失败', 'error');
    }
}

// === Share Link ===
function copyShareLink(itemType, uuid) {
    const url = `${window.location.origin}/?detail=${itemType}:${uuid}`;
    navigator.clipboard.writeText(url).then(() => {
        showToast('链接已复制到剪贴板', 'success');
    }).catch(() => {
        showToast('复制失败，请手动复制地址栏', 'error');
    });
}

// === Modals ===
function initModals() {
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeModal(overlay.id);
        });
        overlay.querySelector('.modal-close').addEventListener('click', () => {
            closeModal(overlay.id);
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay.show').forEach(m => {
                closeModal(m.id);
            });
        }
    });
}

function closeModal(id) {
    document.getElementById(id).classList.remove('show');
}

// === Identity Switch ===
function initIdentitySwitch() {
    document.getElementById('identity-badge').addEventListener('click', () => {
        document.getElementById('identity-modal').classList.add('show');
        document.getElementById('identity-input').focus();
    });

    document.getElementById('identity-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('identity-input').value.trim();
        if (!name) return;

        try {
            const resp = await fetch('/set-identity', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name }),
            });
            const data = await resp.json();
            if (data.ok) {
                document.getElementById('identity-name').textContent = name;
                closeModal('identity-modal');
                showToast(`身份已切换为: ${name}`, 'success');
                loadItems();
            }
        } catch (err) {
            showToast('切换失败', 'error');
        }
    });
}

// === Text Post ===
function initTextPost() {
    document.getElementById('btn-text-post').addEventListener('click', () => {
        document.getElementById('text-modal').classList.add('show');
        document.getElementById('text-form').querySelector('[name="title"]').focus();
    });

    document.getElementById('text-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        const fd = new FormData();
        fd.append('upload_type', 'text');
        fd.append('title', form.querySelector('[name="title"]').value);
        fd.append('content', form.querySelector('[name="content"]').value);
        fd.append('description', form.querySelector('[name="description"]').value);

        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.textContent = '发布中...';

        try {
            const resp = await fetch('/api/upload', { method: 'POST', body: fd });
            const data = await resp.json();
            if (data.ok) {
                closeModal('text-modal');
                form.reset();
                showToast('文字已发布', 'success');
                loadItems();
            } else {
                showToast(data.error || '发布失败', 'error');
            }
        } catch (err) {
            showToast('网络错误', 'error');
        }
        btn.disabled = false;
        btn.textContent = '发布';
    });
}

// === Toast ===
function showToast(msg, type) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = msg;
    toast.style.cssText = `
        position: fixed;
        top: 70px;
        right: 20px;
        padding: 10px 20px;
        border-radius: 8px;
        color: #fff;
        font-size: 14px;
        z-index: 2000;
        animation: slideIn 0.3s ease;
        background: ${type === 'success' ? '#27ae60' : '#e74c3c'};
        box-shadow: 0 4px 12px rgba(0,0,0,0.2);
    `;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s';
        setTimeout(() => toast.remove(), 300);
    }, 2500);
}

// === Utilities ===
function formatSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts + (ts.includes('+') ? '' : ''));
    const now = new Date();
    const diff = now - d;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 604800000) return Math.floor(diff / 86400000) + ' 天前';
    return d.toLocaleDateString('zh-CN');
}

function escHtml(s) {
    if (!s) return '';
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
}

function escAttr(s) {
    if (!s) return '';
    return s.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function linkify(text) {
    // Auto-link URLs
    return text.replace(
        /(https?:\/\/[^\s<>"']+)/g,
        '<a href="$1" target="_blank" rel="noopener">$1</a>'
    );
}

// Check URL for detail param on load
(function checkDetailParam() {
    const params = new URLSearchParams(window.location.search);
    const detail = params.get('detail');
    if (detail) {
        const parts = detail.split(':');
        if (parts.length === 2) {
            setTimeout(() => openDetail(parts[0], parts[1]), 500);
        }
    }
})();
