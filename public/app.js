const types = {
    login: { single: 'Web girişi', plural: 'Web girişleri', icon: 'globe', hint: 'Site adresi, kullanıcı adı ve parola' },
    server: { single: 'Sunucu', plural: 'Sunucular', icon: 'hard-drives', hint: 'IP, port ve bağlantı bilgileri' },
    key: { single: 'Anahtar', plural: 'Anahtarlar', icon: 'key', hint: 'SSH anahtarı, token veya API anahtarı' },
    note: { single: 'Not', plural: 'Notlar', icon: 'note', hint: 'Önemli bilgiler ve bağlantılar' }
};

const state = { records: [], loading: true, filter: 'all', sort: 'recent', search: '', selected: null, editing: null, revealedField: null };
const select = (selector) => document.querySelector(selector);
const list = select('#record-list');
const detail = select('#details');
const editor = select('#editor');
const form = select('#record-form');
const removeDialog = select('#remove-dialog');
const toast = select('#toast');
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
let toastTimer;

function make(tag, options = {}, ...children) {
    const node = document.createElement(tag);
    if (options.class) node.className = options.class;
    if (options.text !== undefined) node.textContent = options.text;
    for (const [name, value] of Object.entries(options.attrs || {})) node.setAttribute(name, value);
    node.append(...children.filter(Boolean));
    return node;
}

function icon(name) {
    return make('i', { class: 'icon i-' + name, attrs: { 'aria-hidden': 'true' } });
}

function button(action, label, symbol, className = 'icon-button', ...children) {
    return make('button', {
        class: className,
        attrs: { type: 'button', 'data-action': action, 'aria-label': label, title: label }
    }, symbol && icon(symbol), ...children);
}

function categoryMark(kind) {
    return make('span', { class: 'category-mark ' + kind }, icon(types[kind].icon));
}

function notify(message, error = false) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.hidden = false;
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3200);
}

async function api(path, method = 'GET', body) {
    let response;
    try {
        response = await fetch('/api/records' + path, {
            method,
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined
        });
    } catch {
        throw new Error('Keys sunucusuna bağlanılamadı.');
    }
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'İşlem tamamlanamadı.');
    return result;
}

function visibleRecords() {
    const query = state.search.trim().toLocaleLowerCase('tr-TR');
    const rows = state.records.filter((record) => {
        if (state.filter === 'favorites' && !record.favorite) return false;
        if (types[state.filter] && record.kind !== state.filter) return false;
        if (!query) return true;
        const terms = [record.title, record.username, record.host, record.notes, ...record.tags,
            record.sshKeyPath || '', record.sshHostFingerprint || '',
            ...record.links.flatMap((link) => [link.label, link.url])];
        return terms.some((term) => term.toLocaleLowerCase('tr-TR').includes(query));
    });
    if (state.sort === 'title') return rows.sort((a, b) => a.title.localeCompare(b.title, 'tr-TR'));
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function recordSummary(record) {
    if (record.host) return record.host + (record.port ? ':' + record.port : '');
    if (record.username) return record.username;
    if (record.links[0]) return record.links[0].label || new URL(record.links[0].url).hostname;
    if (record.notes) return record.notes.split('\n')[0];
    return types[record.kind].single;
}

function recordRow(record) {
    const selected = record.id === state.selected;
    const item = make('li', { class: 'record-row' + (selected ? ' selected' : '') });
    const open = make('button', {
        class: 'record-button',
        attrs: { type: 'button', 'data-action': 'select', 'aria-pressed': String(selected) }
    }, categoryMark(record.kind),
    make('span', { class: 'record-ident' },
        make('strong', { text: record.title }), make('small', { text: recordSummary(record) })),
    make('span', { class: 'type-tag ' + record.kind, text: types[record.kind].single }));
    const star = button('favorite', record.favorite ? 'Favoriden çıkar' : 'Favoriye ekle', 'star', 'icon-button' + (record.favorite ? ' starred' : ''));
    star.setAttribute('aria-pressed', String(record.favorite));
    item.dataset.id = record.id;
    item.append(open, star);
    return item;
}

function emptyList() {
    let title = 'İlk kaydını oluştur';
    let description = 'Bir hesap, sunucu, anahtar ya da not ekleyerek başla.';
    if (state.search.trim()) {
        title = 'Sonuç bulunamadı';
        description = 'Başka bir kelime dene veya farklı bir kategori seç.';
    } else if (state.filter === 'favorites') {
        title = 'Favori kaydın yok';
        description = 'Bir kaydın yıldızına tıklayarak onu buraya ekleyebilirsin.';
    } else if (types[state.filter]) {
        title = 'Bu kategori boş';
        description = types[state.filter].hint + ' ekle.';
    }
    const symbol = state.search.trim() ? 'magnifying-glass' : state.filter === 'favorites' ? 'star' : 'key';
    const showAdd = !state.search.trim() && state.filter !== 'favorites';
    return make('div', { class: 'empty' },
        make('div', { class: 'empty-art', attrs: { 'aria-hidden': 'true' } }, make('span', { class: 'empty-mark' }, icon(symbol))),
        make('h3', { text: title }), make('p', { text: description }),
        showAdd && button('new', 'Kayıt ekle', 'plus', 'button secondary', 'Kayıt ekle'));
}

function quickAdd() {
    const buttons = Object.entries(types).map(([kind, value]) => {
        const item = make('button', { class: 'quick-item', attrs: { type: 'button', 'data-action': 'new', 'data-kind': kind } },
            categoryMark(kind), make('span', {}, make('strong', { text: value.single }), make('small', { text: value.hint })), icon('arrow-up-right'));
        return item;
    });
    detail.replaceChildren(
        make('header', { class: 'quick-header' }, icon('plus'), make('h2', { text: 'Hızlı ekle' })),
        make('div', { class: 'quick-grid' }, ...buttons)
    );
}

function detailField(label, value, options = {}) {
    if (!value) return null;
    const copy = button('copy', options.copyLabel || label + ' kopyala', 'copy');
    if (options.href) copy.dataset.link = options.href;
    else copy.dataset.field = options.field;
    const revealed = options.field === state.revealedField;
    const text = make(options.secret ? 'pre' : 'code', { text: options.secret && !revealed ? '••••••••••••' : value });
    const controls = [options.href
        ? make('a', { class: 'detail-link', attrs: { href: options.href, title: options.href } }, text, icon('arrow-up-right'))
        : text];
    if (options.secret) {
        const reveal = button('reveal', label + (revealed ? ' gizle' : ' göster'),
            revealed ? 'eye-slash' : 'eye', 'button text-button reveal-button', revealed ? 'Gizle' : 'Göster');
        reveal.dataset.field = options.field;
        controls.push(reveal);
    }
    controls.push(copy);
    return make('div', { class: 'detail-field' + (options.secret ? ' multiline' : '') },
        make('span', { text: label }),
        make('div', { class: 'detail-field-value' }, ...controls));
}

function renderDetail(record) {
    if (!record) {
        detail.removeAttribute('data-id');
        quickAdd();
        return;
    }
    detail.dataset.id = record.id;
    const label = types[record.kind];
    const header = make('header', { class: 'detail-header' }, categoryMark(record.kind),
        make('div', {}, make('h2', { text: record.title }), make('small', { text: label.single + ' · ' + dateFormat.format(new Date(record.updatedAt)) })),
        button('favorite', record.favorite ? 'Favoriden çıkar' : 'Favoriye ekle', 'star', 'icon-button' + (record.favorite ? ' starred' : '')));
    const actions = make('div', { class: 'detail-actions' },
        button('edit', 'Düzenle', 'pencil-simple', 'button secondary', 'Düzenle'),
        button('delete', 'Kaydı sil', 'trash'));
    const sshLinks = record.kind === 'server'
        ? record.links.filter((link) => link.url.startsWith('ssh://'))
        : [];
    const fields = [
        detailField('Kullanıcı adı', record.username, { field: 'username' }),
        detailField('Sunucu', record.host, { field: 'host' }),
        detailField('Port', record.port, { field: 'port' }),
        detailField('SSH anahtarı', record.sshKey, { field: 'sshKey', secret: true }),
        ...sshLinks.map((link) => detailField('SSH', link.url, { href: link.url, copyLabel: 'SSH bağlantısını kopyala' })),
        detailField('Anahtar yolu', record.sshKeyPath, { field: 'sshKeyPath' }),
        detailField('ED25519 parmak izi', record.sshHostFingerprint, { field: 'sshHostFingerprint' }),
        detailField(record.kind === 'key' ? 'Anahtar' : 'Parola / gizli bilgi', record.secret, { field: 'secret', secret: true })
    ].filter(Boolean);
    const links = record.links.filter((link) => !sshLinks.includes(link)).map((link) => make('a', {
        class: 'record-link',
        attrs: { href: link.url, target: '_blank', rel: 'noopener noreferrer', title: link.url }
    }, icon('link-simple'), make('span', { text: link.label || link.url }), icon('arrow-up-right')));
    const tags = record.tags.map((tag) => make('span', { text: tag }));
    detail.replaceChildren(...[
        header,
        actions,
        fields.length && make('section', { class: 'detail-section' }, ...fields),
        links.length && make('section', { class: 'detail-section' }, make('h3', { text: 'Linkler' }), make('div', { class: 'record-links' }, ...links)),
        record.notes && make('section', { class: 'detail-section' }, make('h3', { text: 'Notlar' }), make('p', { class: 'notes', text: record.notes })),
        tags.length && make('section', { class: 'detail-section' }, make('h3', { text: 'Etiketler' }), make('div', { class: 'tags' }, ...tags))
    ].filter(Boolean));
}

function render() {
    const tabs = document.querySelectorAll('.nav-item');
    for (const tab of tabs) {
        const selected = tab.dataset.filter === state.filter;
        tab.classList.toggle('active', selected);
        if (selected) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
    }
    const counts = { all: state.records.length, favorites: 0, login: 0, server: 0, key: 0, note: 0 };
    for (const record of state.records) {
        counts[record.kind]++;
        if (record.favorite) counts.favorites++;
    }
    for (const [type, count] of Object.entries(counts)) select('[data-count="' + type + '"]').textContent = count;
    select('#page-title').textContent = types[state.filter]?.plural || (state.filter === 'favorites' ? 'Favoriler' : 'Tüm kayıtlar');
    select('#page-description').textContent = state.filter === 'favorites'
        ? 'Sık kullandığın kayıtlar.'
        : types[state.filter]?.hint || 'Giriş bilgilerin, sunucuların ve önemli bağlantıların.';

    const rows = visibleRecords();
    select('#record-count').textContent = rows.length;
    list.setAttribute('aria-busy', String(state.loading));
    if (state.loading) {
        list.replaceChildren(make('div', { class: 'loading-records', attrs: { role: 'status', 'aria-label': 'Kayıtlar yükleniyor' } },
            ...Array.from({ length: 3 }, () => make('div', { class: 'loading-record', attrs: { 'aria-hidden': 'true' } },
                make('span'), make('span'), make('span')))));
    } else {
        list.replaceChildren(rows.length ? make('ul', { class: 'records' }, ...rows.map(recordRow)) : emptyList());
    }
    const selected = rows.find((record) => record.id === state.selected);
    if (!selected) {
        state.selected = null;
        state.revealedField = null;
    }
    renderDetail(selected);
}

function updateRecord(record) {
    const index = state.records.findIndex((item) => item.id === record.id);
    if (index === -1) state.records.push(record);
    else state.records[index] = record;
}

function showRecord(record) {
    state.selected = record.id;
    state.revealedField = null;
    render();
    if (matchMedia('(max-width: 785px)').matches) detail.scrollIntoView({ block: 'nearest' });
}

function syncFormCategory() {
    const kind = form.elements.kind.value;
    select('#server-fields').hidden = !['server', 'key'].includes(kind);
    select('#credential-fields').hidden = kind === 'note';
    select('#secret-label').textContent = kind === 'key' ? 'Anahtar / token' : 'Parola / gizli bilgi';
    select('#secret').placeholder = kind === 'key' ? 'Anahtar veya token' : 'Parola veya gizli bilgi';
    select('#choose-key').hidden = kind !== 'key';
    select('#ssh-key-fields').hidden = kind !== 'server';
}

function linkRow(link = {}) {
    const fields = select('#link-fields');
    if (fields.children.length === 12) return;
    const label = make('input', { attrs: { type: 'text', 'aria-label': 'Link adı', placeholder: 'Adı', maxlength: '100' } });
    const url = make('input', { attrs: { type: 'text', 'aria-label': 'Link adresi', placeholder: 'https://…', maxlength: '2048' } });
    label.value = link.label || '';
    url.value = link.url || '';
    const remove = button('remove-link', 'Linki kaldır', 'x');
    fields.append(make('div', { class: 'link-row' }, label, url, remove));
    select('#add-link').disabled = fields.children.length >= 12;
    return url;
}

function editRecord(record, kind) {
    state.editing = record || null;
    select('#editor-title').textContent = record ? 'Kaydı düzenle' : 'Yeni kayıt';
    form.reset();
    select('#form-error').hidden = true;
    form.elements.kind.value = record?.kind || kind || (types[state.filter] ? state.filter : 'login');
    for (const name of ['title', 'username', 'secret', 'sshKey', 'sshKeyPath', 'sshHostFingerprint', 'host', 'port', 'notes']) {
        form.elements[name].value = record?.[name] || '';
    }
    form.elements.tags.value = record?.tags.join(', ') || '';
    select('#link-fields').replaceChildren();
    for (const link of record?.links.length ? record.links : [{}]) linkRow(link);
    syncFormCategory();
    editor.showModal();
    form.elements.title.focus();
}

select('#new-record').addEventListener('click', () => editRecord());
select('#search').addEventListener('input', (event) => {
    state.search = event.target.value;
    render();
});
select('#sort').addEventListener('change', (event) => {
    state.sort = event.target.value;
    render();
});
select('#navigation').addEventListener('click', (event) => {
    const tab = event.target.closest('[data-filter]');
    if (!tab) return;
    state.filter = tab.dataset.filter;
    state.selected = null;
    state.revealedField = null;
    render();
});
document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !editor.open && !removeDialog.open) {
        event.preventDefault();
        select('#search').focus();
    }
});

async function recordAction(event) {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    const action = control.dataset.action;
    const id = control.closest('[data-id]')?.dataset.id;
    const record = state.records.find((item) => item.id === id);
    if (action === 'new') {
        editRecord(null, control.dataset.kind);
        return;
    }
    if (!record) return;
    try {
        if (action === 'select') showRecord(record);
        if (action === 'edit') editRecord(record);
        if (action === 'delete') {
            removeDialog.dataset.id = id;
            removeDialog.returnValue = '';
            select('#remove-description').textContent = '“' + record.title + '” kaydı kalıcı olarak silinecek.';
            removeDialog.showModal();
        }
        if (action === 'reveal') {
            const field = control.dataset.field;
            state.revealedField = state.revealedField === field ? null : field;
            renderDetail(record);
            detail.querySelector('[data-action="reveal"][data-field="' + CSS.escape(field) + '"]')?.focus();
        }
        if (action === 'copy') {
            await navigator.clipboard.writeText(control.dataset.link ?? record[control.dataset.field]);
            notify('Panoya kopyalandı.');
        }
        if (action === 'favorite') {
            control.disabled = true;
            try {
                updateRecord(await api('/' + id, 'PATCH', { favorite: !record.favorite }));
                render();
            } finally {
                control.disabled = false;
            }
        }
    } catch (error) {
        notify(error.message || 'İşlem tamamlanamadı.', true);
    }
}

list.addEventListener('click', recordAction);
detail.addEventListener('click', recordAction);
select('#kind').addEventListener('change', syncFormCategory);
select('#add-link').addEventListener('click', () => linkRow()?.focus());
select('#link-fields').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove-link"]');
    if (!button) return;
    button.closest('.link-row').remove();
    select('#add-link').disabled = false;
    if (!select('#link-fields').children.length) linkRow();
});
select('#choose-key').addEventListener('click', () => select('#key-file').click());
select('#choose-ssh-key').addEventListener('click', () => select('#key-file').click());
select('#key-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
        if (file.size > 64000) throw new Error('Şu anda 64 KB’a kadar anahtar dosyaları eklenebilir.');
        const field = form.elements.kind.value === 'server' ? 'sshKey' : 'secret';
        form.elements[field].value = await file.text();
        if (!form.elements.title.value.trim()) form.elements.title.value = file.name;
    } catch (error) {
        const message = select('#form-error');
        message.textContent = error.message;
        message.hidden = false;
    } finally {
        event.target.value = '';
    }
});
editor.querySelectorAll('[data-close="editor"]').forEach((button) => {
    button.addEventListener('click', () => editor.close());
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = select('#save-record');
    const message = select('#form-error');
    const value = Object.fromEntries(new FormData(form));
    value.links = [...select('#link-fields').children].map((row) => {
        const [label, url] = row.querySelectorAll('input');
        return { label: label.value, url: url.value };
    });
    value.tags = value.tags.split(',');
    const editing = state.editing;
    if (editing) value.revision = editing.revision;
    message.hidden = true;
    submit.disabled = true;
    try {
        const record = await api(editing ? '/' + editing.id : '', editing ? 'PUT' : 'POST', value);
        updateRecord(record);
        editor.close();
        if (state.filter === 'favorites' && !record.favorite || types[state.filter] && state.filter !== record.kind) {
            state.filter = 'all';
        }
        select('#search').value = '';
        state.search = '';
        showRecord(record);
        notify('Kayıt kaydedildi.');
    } catch (error) {
        message.textContent = error.message;
        message.hidden = false;
        message.scrollIntoView({ block: 'nearest' });
    } finally {
        submit.disabled = false;
    }
});

removeDialog.addEventListener('close', async () => {
    if (removeDialog.returnValue !== 'delete') return;
    const id = removeDialog.dataset.id;
    try {
        await api('/' + id, 'DELETE');
        state.records = state.records.filter((record) => record.id !== id);
        render();
        notify('Kayıt silindi.');
    } catch (error) {
        notify(error.message, true);
    }
});

render();
try {
    state.records = await api('');
} catch (error) {
    const message = select('#load-error');
    message.textContent = error.message;
    message.hidden = false;
} finally {
    state.loading = false;
    render();
}

