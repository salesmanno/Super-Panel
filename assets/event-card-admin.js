(() => {
    'use strict';

    const endpoint = '/api/event_card_admin.php';
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
        '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    }[char]));
    const money = value => `${new Intl.NumberFormat('nb-NO',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value) || 0)} kr`;
    const current = { element:null, modal:null, instance:null, eventId:null, kind:null, event:null, token:'', dirty:false, savedNotes:'', requestId:null, requestFingerprint:null, loading:false, saving:false, session:0, notesSupported:true };

    function uuid() {
        if (window.crypto?.randomUUID) return window.crypto.randomUUID();
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        return [...bytes].map((byte,index) => `${[4,6,8,10].includes(index) ? '-' : ''}${byte.toString(16).padStart(2,'0')}`).join('');
    }

    function formatDate(value) {
        const raw = String(value ?? '');
        const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
        return match ? `${match[3]}.${match[2]}.${match[1]}` : raw;
    }

    function frameMarkup() {
        const title = current.kind === 'notes' ? 'Arrangementsnotater' : 'Inntekter og utgifter';
        const preview = document.body.classList.contains('portal-wpreview');
        const header = preview
            ? `<header class="eca-header eca-preview-header"><p class="eca-event-title">${escapeHtml(current.event?.title || 'Arrangement')}</p></header>`
            : `<header class="eca-header">
                <div><span class="eca-kicker">ARRANGEMENTSADMIN</span><h2 id="eca-title">${title}</h2><p class="eca-event-title">${escapeHtml(current.event?.title || 'Arrangement')}</p></div>
                <button class="eca-close" type="button" data-eca-close aria-label="Lukk"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
            </header>`;
        return `<section class="eca-panel"${preview ? '' : ' role="dialog" aria-modal="true" aria-labelledby="eca-title"'}>
            ${header}
            <div class="eca-body" data-eca-body><div class="eca-loading" role="status"><span></span><span></span><span></span><small>Henter arrangementsdata …</small></div></div>
        </section>`;
    }

    function shell() {
        const wrapper = document.createElement('div');
        wrapper.className = 'eca-shell';
        wrapper.innerHTML = frameMarkup();
        return wrapper;
    }

    function dirtyCloseAllowed() {
        if (!current.dirty) return true;
        return window.confirm('Du har ulagrede endringer eller et uregistrert utkast. Vil du lukke uten å lagre?');
    }

    function canClose() {
        return !current.saving && dirtyCloseAllowed();
    }

    function isCurrent(element,session) {
        return current.element === element && current.session === session;
    }

    function retire(element,session) {
        if (!isCurrent(element,session)) return;
        current.element = null;
        current.modal = null;
        current.instance = null;
        current.dirty = false;
        current.loading = false;
        current.saving = false;
    }

    function close() {
        if (document.body.classList.contains('portal-wpreview') && window.PortalWorkspace?.close) {
            return window.PortalWorkspace.close();
        }
        if (current.instance) {
            if (!canClose()) return false;
            current.dirty = false;
            current.instance.hide();
            return true;
        }
        else if (current.modal && canClose()) {
            const element = current.element, session = current.session, modal = current.modal;
            modal.remove();
            retire(element,session);
            return true;
        }
        return !current.modal;
    }

    function renderError(message) {
        const body = current.element?.querySelector('[data-eca-body]');
        if (!body) return;
        body.innerHTML = `<div class="eca-error" role="alert"><i class="bi bi-exclamation-circle" aria-hidden="true"></i><strong>${escapeHtml(message || 'Data kunne ikke hentes.')}</strong><button type="button" class="btn btn-sm btn-outline-secondary" data-eca-retry>Prøv igjen</button></div>`;
    }

    function renderNotes() {
        const body = current.element.querySelector('[data-eca-body]');
        const notes = String(current.event?.notes ?? '');
        current.savedNotes = notes;
        current.dirty = false;
        body.innerHTML = `<form class="eca-notes-form" data-eca-notes-form>
            <label for="eca-notes">Notater for arrangementet</label>
            <textarea id="eca-notes" class="form-control eca-textarea" maxlength="5000" rows="12" aria-describedby="eca-note-help eca-note-count">${escapeHtml(notes)}</textarea>
            <div class="eca-note-meta"><small id="eca-note-help">Interne notater, synlige for ansatte.</small><span id="eca-note-count">${notes.length} tegn</span></div>
            ${!current.notesSupported ? '<p class="eca-notes-unavailable" role="alert">Notater kan ikke lagres akkurat nå fordi notatfeltet ikke er tilgjengelig på serveren. Innholdet som allerede finnes er bevart.</p>' : ''}
            ${notes.length > 5000 ? '<p class="eca-over-limit" role="status">Notatet er lengre enn den nye grensen. Innholdet er bevart; slett tekst før du lagrer.</p>' : ''}
            <div class="eca-message" data-eca-message aria-live="polite"></div>
            <footer class="eca-footer"><span data-eca-save-state>Ingen ulagrede endringer</span><button class="btn btn-success" type="submit" data-eca-save disabled>Lagre notater</button></footer>
        </form>`;
    }

    function renderFinance(data) {
        const body = current.element.querySelector('[data-eca-body]');
        const summary = data.summary || {};
        const transactions = Array.isArray(data.transactions) ? data.transactions : [];
        const transactionRows = transactions.map(item => {
            const income = item.entry_type === 'income';
            const title = item.item_name || (income ? 'Inntekt' : 'Utgift');
            const notes = String(item.notes ?? '');
            return `<article class="eca-transaction">
                <span class="eca-transaction-mark ${income ? 'is-income' : 'is-expense'}" aria-hidden="true"><i class="bi ${income ? 'bi-arrow-down-left' : 'bi-arrow-up-right'}"></i></span>
                <span class="eca-transaction-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(formatDate(item.date))}</small>${notes ? `<span class="eca-transaction-note">${escapeHtml(notes)}</span>` : ''}</span>
                <strong class="eca-amount ${income ? 'is-income' : 'is-expense'}">${income ? '+' : '−'}${money(item.amount)}</strong>
            </article>`;
        }).join('');
        body.innerHTML = `<div class="eca-finance">
            <section class="eca-summary" aria-label="Resultatoversikt">
                <div><small>INNTEKTER</small><strong>${money(summary.total_income)}</strong></div>
                <div><small>UTGIFTER</small><strong>${money(summary.total_expense)}</strong></div>
                <div class="eca-net"><small>NETTO</small><strong>${money(summary.net_result)}</strong></div>
            </section>
            <section class="eca-ledger"><div class="eca-section-heading"><div><h3>Transaksjoner</h3><p>${transactions.length} registrert${transactions.length === 1 ? '' : 'e'}</p></div></div>
                ${transactionRows ? `<div class="eca-transaction-list">${transactionRows}</div>` : '<div class="eca-empty"><i class="bi bi-receipt" aria-hidden="true"></i><strong>Ingen transaksjoner ennå</strong><span>Legg inn første inntekt eller utgift nedenfor.</span></div>'}
            </section>
            <form class="eca-entry-form" data-eca-entry-form>
                <h3>Ny post</h3>
                <div class="eca-entry-grid">
                    <label>Type<select class="form-select" name="entry_type" required><option value="income">Inntekt</option><option value="expense">Utgift</option></select></label>
                    <label>Beløp (kr)<input class="form-control" name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" required placeholder="0,00"></label>
                </div>
                <label for="eca-entry-notes">Notat <span>valgfritt</span></label>
                <textarea id="eca-entry-notes" class="form-control eca-textarea eca-entry-note" name="notes" maxlength="2000" rows="3" placeholder="Hva gjelder posten?"></textarea>
                <div class="eca-note-meta"><span></span><span data-eca-entry-count>0 / 2000 tegn</span></div>
                <div class="eca-message" data-eca-message aria-live="polite"></div>
                <footer class="eca-footer"><span data-eca-save-state>Beløpet må være større enn null</span><button class="btn btn-success" type="submit" data-eca-save>Legg til post</button></footer>
            </form>
        </div>`;
    }

    async function load(session=current.session,element=current.element) {
        const body = element?.querySelector('[data-eca-body]');
        if (!body || !isCurrent(element,session) || current.loading) return;
        current.loading = true;
        body.innerHTML = '<div class="eca-loading" role="status"><span></span><span></span><span></span><small>Henter arrangementsdata …</small></div>';
        try {
            const response = await fetch(`${endpoint}?event_id=${encodeURIComponent(current.eventId)}`, {credentials:'same-origin',cache:'no-store'});
            const data = await response.json();
            if (!isCurrent(element,session)) return;
            if (!response.ok || !data.success) throw new Error(data.message || 'Kunne ikke hente arrangementsdata.');
            current.event = data.event || {};
            current.token = data.csrf_token || '';
            current.notesSupported = data.notes_supported !== false;
            const localTitle = current.element.querySelector('#eca-title');
            if (localTitle) localTitle.textContent = current.kind === 'notes' ? 'Arrangementsnotater' : 'Inntekter og utgifter';
            current.element.querySelector('.eca-event-title').textContent = current.event.title || 'Arrangement';
            if (current.kind === 'notes') renderNotes();
            else renderFinance(data);
        } catch (error) {
            if (isCurrent(element,session)) renderError(error.message);
        } finally {
            if (isCurrent(element,session)) current.loading = false;
        }
    }

    async function post(payload,eventId,token) {
        const response = await fetch(endpoint, {
            method:'POST',
            credentials:'same-origin',
            headers:{'Content-Type':'application/json','X-CSRF-Token':token},
            body:JSON.stringify({...payload,event_id:eventId,csrf_token:token})
        });
        let result;
        try { result = await response.json(); } catch (_) { throw new Error('Svar fra serveren kunne ikke leses. Prøv igjen.'); }
        if (!response.ok || !result.success) throw new Error(result.message || 'Lagringen feilet. Prøv igjen.');
        return result;
    }

    function setBusy(form,busy) {
        const button = form.querySelector('[data-eca-save]');
        if (!button) return;
        button.disabled = busy;
        button.dataset.originalText ||= button.textContent;
        button.textContent = busy ? 'Lagrer …' : button.dataset.originalText;
        form.setAttribute('aria-busy',String(busy));
    }

    function wire() {
        const wrapper = current.element;
        const session = current.session;
        wrapper.addEventListener('click',event => {
            if (!isCurrent(wrapper,session)) return;
            if (event.target.closest('[data-eca-close]')) { close(); return; }
            if (event.target.closest('[data-eca-retry]')) load(session,wrapper);
        });
        wrapper.addEventListener('input',event => {
            if (!isCurrent(wrapper,session)) return;
            if (event.target.matches('#eca-notes')) {
                const value = event.target.value;
                current.dirty = value !== current.savedNotes;
                wrapper.querySelector('#eca-note-count').textContent = `${value.length} tegn`;
                wrapper.querySelector('[data-eca-save]').disabled = !current.dirty || !current.notesSupported;
                wrapper.querySelector('[data-eca-save-state]').textContent = current.dirty ? 'Endringer ikke lagret' : 'Ingen ulagrede endringer';
                const overLimit = wrapper.querySelector('.eca-over-limit');
                if (value.length <= 5000) overLimit?.remove();
                else if (!overLimit) event.target.insertAdjacentHTML('afterend','<p class="eca-over-limit" role="status">Notatet er lengre enn den nye grensen. Innholdet er bevart; slett tekst før du lagrer.</p>');
            }
            if (event.target.matches('[name="notes"]')) wrapper.querySelector('[data-eca-entry-count]').textContent = `${event.target.value.length} / 2000 tegn`;
            if (event.target.matches('[name="amount"], [name="notes"]') && event.target.closest('[data-eca-entry-form]')) {
                const entryForm = event.target.closest('[data-eca-entry-form]');
                current.dirty = !!entryForm.elements.amount.value || !!entryForm.elements.notes.value;
            }
        });
        wrapper.addEventListener('submit',async event => {
            if (!isCurrent(wrapper,session)) return;
            const notesForm = event.target.closest('[data-eca-notes-form]');
            const entryForm = event.target.closest('[data-eca-entry-form]');
            if (!notesForm && !entryForm) return;
            event.preventDefault();
            if (current.saving) return;
            const form = notesForm || entryForm;
            const message = form.querySelector('[data-eca-message]');
            message.textContent = '';
            if (notesForm) {
                const notes = form.querySelector('#eca-notes').value;
                if (!current.notesSupported) {
                    message.textContent = 'Notater kan ikke lagres fordi notatfeltet ikke er tilgjengelig på serveren.';
                    return;
                }
                if (notes.length > 5000) {
                    message.textContent = 'Notatet er lengre enn 5000 tegn. Kort ned teksten før du lagrer.';
                    return;
                }
                current.saving = true;
                setBusy(form,true);
                try {
                    await post({action:'notes',notes},current.eventId,current.token);
                    if (!isCurrent(wrapper,session)) return;
                    current.savedNotes = notes;
                    current.dirty = false;
                    await load(session,wrapper);
                    if (typeof window.toast?.quickSuccess === 'function') window.toast.quickSuccess('Arrangementsnotater','Notatene er lagret.');
                } catch (error) {
                    if (isCurrent(wrapper,session)) message.textContent = error.message;
                } finally {
                    if (isCurrent(wrapper,session)) { current.saving = false; if (form.isConnected) setBusy(form,false); }
                }
                return;
            }
            const entryType = form.elements.entry_type.value;
            const amount = Number(form.elements.amount.value);
            const notes = form.elements.notes.value;
            if (!Number.isFinite(amount) || amount <= 0) { message.textContent = 'Beløpet må være større enn null.'; return; }
            if (notes.length > 2000) { message.textContent = 'Notatet kan ikke være lengre enn 2000 tegn.'; return; }
            const fingerprint = JSON.stringify([entryType,amount,notes]);
            if (!current.requestId || current.requestFingerprint !== fingerprint) {
                current.requestId = uuid();
                current.requestFingerprint = fingerprint;
            }
            const requestId = current.requestId;
            current.saving = true;
            setBusy(form,true);
            try {
                await post({action:'entry',entry_type:entryType,amount,notes,request_id:requestId},current.eventId,current.token);
                if (!isCurrent(wrapper,session)) return;
                current.requestId = null;
                current.requestFingerprint = null;
                current.dirty = false;
                await load(session,wrapper);
                if (typeof window.toast?.quickSuccess === 'function') window.toast.quickSuccess('Arrangement','Posten er lagt til.');
            } catch (error) {
                if (isCurrent(wrapper,session)) message.textContent = `${error.message} Du kan prøve igjen uten å opprette en duplikatpost.`;
            } finally {
                if (isCurrent(wrapper,session)) { current.saving = false; if (form.isConnected) setBusy(form,false); }
            }
        });
    }

    function show(element=current.element,session=current.session) {
        if (document.body.classList.contains('portal-wpreview') && window.PortalWorkspace?.showTemporary) {
            return window.PortalWorkspace.showTemporary(element, current.kind === 'notes' ? 'Arrangementsnotater' : 'Inntekter og utgifter', {
                className:'event-card-admin',
                beforeClose:canClose,
                onClose:()=>retire(element,session)
            });
        }
        if (window.bootstrap?.Modal) {
            const modal = document.createElement('div');
            modal.className = 'modal fade eca-bootstrap-modal';
            modal.tabIndex = -1;
            modal.setAttribute('aria-hidden','true');
            modal.innerHTML = '<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg"><div class="modal-content"></div></div>';
            modal.querySelector('.modal-content').appendChild(element);
            document.body.appendChild(modal);
            current.modal = modal;
            current.instance = window.bootstrap.Modal.getOrCreateInstance(modal);
            modal.addEventListener('hide.bs.modal',event => { if (!canClose()) event.preventDefault(); });
            modal.addEventListener('hidden.bs.modal',()=>{ modal.remove();retire(element,session); });
            current.instance.show();
            return true;
        } else {
            const overlay = document.createElement('div');
            overlay.className = 'eca-fallback-overlay';
            overlay.appendChild(element);
            overlay.addEventListener('click',event=>{ if (event.target === overlay) close(); });
            document.body.appendChild(overlay);
            current.modal = overlay;
            return true;
        }
    }

    function open(eventId,kind) {
        if (!['notes','finance'].includes(kind)) return;
        if (current.element && !close()) return;
        current.session += 1;
        current.eventId = String(eventId);
        current.kind = kind;
        current.event = {};
        current.token = '';
        current.dirty = false;
        current.savedNotes = '';
        current.requestId = null;
        current.requestFingerprint = null;
        current.loading = false;
        current.saving = false;
        current.notesSupported = true;
        current.element = shell();
        const session = current.session;
        const element = current.element;
        wire();
        if (!show(element,session)) {
            retire(element,session);
            return false;
        }
        load(session,element);
    }

    window.EventCardAdmin = {open};
})();
