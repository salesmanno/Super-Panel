(() => {
    'use strict';

    const endpoint = '/api/member_customer_profile.php';
    const fieldSpecs = [
        ['first_name', 'Fornavn', 'text', 255],
        ['last_name', 'Etternavn', 'text', 255],
        ['email', 'E-post', 'email', 255],
        ['phone', 'Telefon', 'tel', 50],
        ['date_of_birth', 'Fødselsdato', 'date', 10],
        ['company_name', 'Firmanavn', 'text', 255],
        ['address_street', 'Gateadresse', 'text', 255],
        ['address_zip', 'Postnummer', 'text', 50],
        ['address_city', 'Poststed', 'text', 255],
        ['address_country', 'Land', 'text', 100],
        ['customer_type', 'Kundetype', 'text', 20],
        ['status', 'Kundestatus', 'text', 50],
        ['notes', 'Notater', 'textarea', 5000]
    ];
    const readOnlySpecs = [
        ['customer_id', 'Kunde-ID'], ['member_id', 'Medlems-ID'], ['customer_code', 'Kundekode'],
        ['source', 'Kilde'], ['customer_age', 'Alder'], ['payment_status', 'Betalingsstatus'],
        ['created_at', 'Opprettet'], ['updated_at', 'Sist oppdatert']
    ];
    let current = null;

    const stringValue = value => String(value ?? '');
    const make = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };

    function createEditor(memberId) {
        const host = make('section', 'mcp-editor');
        host.setAttribute('aria-label', 'Rediger kundeprofil');
        const intro = make('p', 'mcp-intro',
            'Endringer gjelder kunden på tvers av medlemskap. Medlemsperiode, medlemsstatus og betalingshistorikk endres ikke her.');
        const status = make('p', 'mcp-message');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        const form = make('form', 'mcp-form');
        form.autocomplete = 'off';
        const sections = [
            ['Kontakt og person', ['first_name', 'last_name', 'email', 'phone', 'date_of_birth', 'company_name']],
            ['Adresse', ['address_street', 'address_zip', 'address_city', 'address_country']],
            ['Kundeopplysninger', ['customer_type', 'status', 'notes']]
        ];
        const controls = new Map();
        for (const [title, keys] of sections) {
            const group = make('fieldset', 'mcp-group');
            group.append(make('legend', 'mcp-legend', title));
            const grid = make('div', 'mcp-fields');
            for (const key of keys) {
                const [name, label, type, maxLength] = fieldSpecs.find(spec => spec[0] === key);
                const field = make('div', `mcp-field${type === 'textarea' ? ' mcp-field-wide' : ''}`);
                const inputId = `mcp-${name}`;
                const labelNode = make('label', 'mcp-label', label);
                labelNode.htmlFor = inputId;
                const input = make(type === 'textarea' ? 'textarea' : 'input', 'form-control');
                input.id = inputId;
                input.name = name;
                input.maxLength = maxLength;
                if (type !== 'textarea') input.type = type;
                else input.rows = 4;
                controls.set(name, input);
                field.append(labelNode, input);
                grid.append(field);
            }
            group.append(grid);
            form.append(group);
        }
        const birth = controls.get('date_of_birth');
        const now = new Date();
        birth.max = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const systemGroup = make('section', 'mcp-system');
        systemGroup.append(make('h3', 'mcp-legend', 'Systeminformasjon · skrivebeskyttet'));
        const systemGrid = make('dl', 'mcp-system-grid');
        for (const [key, label] of readOnlySpecs) {
            const cell = make('div', 'mcp-system-item');
            cell.append(make('dt', '', label), make('dd', '', '—'));
            cell.dataset.systemField = key;
            systemGrid.append(cell);
        }
        systemGroup.append(systemGrid);
        form.append(systemGroup);
        const footer = make('div', 'mcp-footer');
        const save = make('button', 'btn btn-primary', 'Lagre endringer');
        save.type = 'submit';
        save.dataset.profileSave = '';
        save.disabled = true;
        const cancel = make('button', 'btn btn-outline-secondary', 'Avbryt');
        cancel.type = 'button';
        cancel.dataset.profileCancel = '';
        footer.append(status, make('div', 'mcp-actions'));
        footer.querySelector('.mcp-actions').append(cancel, save);
        form.append(footer);
        host.append(intro, form);
        controls.forEach(input => { input.disabled = true; });
        return {host, form, status, controls, memberId, baseline: null, saving: false, closingAllowed: false, opener: null, fallbackModal: null};
    }

    function fieldsFrom(editor) {
        return Object.fromEntries(fieldSpecs.map(([key]) => [key, editor.controls.get(key).value]));
    }

    function isDirty(editor) {
        if (!editor.baseline) return false;
        return JSON.stringify(fieldsFrom(editor)) !== JSON.stringify(editor.baseline);
    }

    function canClose(editor) {
        if (editor.saving) return false;
        if (editor.closingAllowed || !isDirty(editor)) return true;
        editor.closingAllowed = window.confirm('Du har ulagrede endringer. Vil du forkaste dem?');
        return editor.closingAllowed;
    }

    function fill(editor, profile) {
        for (const [key] of fieldSpecs) editor.controls.get(key).value = stringValue(profile[key]);
        for (const [key] of readOnlySpecs) {
            const cell = editor.host.querySelector(`[data-system-field="${key}"] dd`);
            cell.textContent = stringValue(profile[key]) || 'Ikke registrert';
        }
        editor.baseline = fieldsFrom(editor);
    }

    function setBusy(editor, busy) {
        editor.saving = busy;
        editor.form.querySelectorAll('input,textarea,button').forEach(control => { control.disabled = busy; });
    }

    function setProfileReady(editor, ready) {
        editor.controls.forEach(control => { control.disabled = !ready; });
        const save = editor.form.querySelector('[data-profile-save]');
        if (save) save.disabled = !ready;
    }

    function closeEditor(editor, force = false) {
        if (window.PortalWorkspace && typeof window.PortalWorkspace.close === 'function') {
            return window.PortalWorkspace.close(force);
        }
        if (editor.fallbackModal && window.bootstrap?.Modal) {
            if (force) {
                editor.closingAllowed = true;
                window.bootstrap.Modal.getOrCreateInstance(editor.fallbackModal).hide();
                return true;
            }
            return canClose(editor) ? (window.bootstrap.Modal.getOrCreateInstance(editor.fallbackModal).hide(), true) : false;
        }
        if (!force && !canClose(editor)) return false;
        editor.fallbackModal?.remove();
        editor.host.remove();
        editor.opener?.focus?.({preventScroll:true});
        current = null;
        return true;
    }

    function ensureFallbackModal(editor) {
        const modal = make('div', 'modal fade mcp-modal');
        modal.tabIndex = -1;
        modal.setAttribute('aria-labelledby', 'mcp-modal-title');
        modal.setAttribute('aria-hidden', 'true');
        const dialog = make('div', 'modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable');
        const content = make('div', 'modal-content');
        const header = make('header', 'modal-header mcp-modal-header');
        const title = make('h2', 'modal-title', 'Kundeprofil');
        title.id = 'mcp-modal-title';
        const close = make('button', 'btn-close');
        close.type = 'button';
        close.setAttribute('aria-label', 'Lukk');
        close.addEventListener('click', () => closeEditor(editor));
        header.append(title, close);
        const body = make('div', 'modal-body');
        body.append(editor.host);
        content.append(header, body);
        dialog.append(content);
        modal.append(dialog);
        document.body.append(modal);
        editor.fallbackModal = modal;
        modal.addEventListener('hide.bs.modal', event => {
            if (!editor.closingAllowed && !canClose(editor)) event.preventDefault();
        });
        modal.addEventListener('hidden.bs.modal', () => {
            modal.remove();
            if (current === editor) current = null;
            editor.opener?.focus?.({preventScroll:true});
        });
        if (window.bootstrap?.Modal) window.bootstrap.Modal.getOrCreateInstance(modal).show();
        else {
            modal.classList.add('show');
            modal.style.display = 'block';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
        }
    }

    async function loadProfile(editor) {
        setProfileReady(editor, false);
        editor.status.textContent = 'Henter kundeprofil …';
        try {
            const response = await fetch(`${endpoint}?member_id=${encodeURIComponent(editor.memberId)}`, {
                credentials: 'same-origin', cache: 'no-store'
            });
            const result = await response.json();
            if (!response.ok || !result.success || !result.profile) throw new Error(result.message || 'Kundeprofilen kunne ikke hentes.');
            if (!editor.host.isConnected) return;
            editor.profile = result.profile;
            editor.version = result.version;
            editor.csrfToken = result.csrf_token;
            fill(editor, result.profile);
            setProfileReady(editor, true);
            editor.status.textContent = '';
        } catch (error) {
            setProfileReady(editor, false);
            editor.status.textContent = error.message || 'Kundeprofilen kunne ikke hentes.';
            if (!editor.host.querySelector('[data-profile-retry]')) {
                const retry = make('button', 'btn btn-outline-secondary btn-sm', 'Prøv igjen');
                retry.type = 'button';
                retry.dataset.profileRetry = '';
                retry.addEventListener('click', () => { retry.remove(); loadProfile(editor); });
                editor.status.after(retry);
            }
        }
    }

    async function save(editor, event) {
        event.preventDefault();
        if (editor.saving || !editor.version || !editor.csrfToken || !editor.form.reportValidity()) {
            if (!editor.csrfToken) editor.status.textContent = 'Sikkerhetstoken mangler. Lukk og åpne kundeprofilen på nytt.';
            return;
        }
        const fields = fieldsFrom(editor);
        editor.status.textContent = 'Lagrer kundeprofil …';
        setBusy(editor, true);
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    member_id: editor.memberId,
                    version: editor.version,
                    csrf_token: editor.csrfToken,
                    fields
                })
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || (response.status === 409
                ? 'Kundeprofilen er endret et annet sted. Kopier endringene dine før du laster den inn på nytt.'
                : 'Kundeprofilen kunne ikke lagres.'));
            if (!result.profile) throw new Error('Lagringssvaret mangler kundeprofilen. Endringene er beholdt i skjemaet.');
            editor.closingAllowed = true;
            editor.status.textContent = result.changed ? 'Kundeprofilen er lagret.' : 'Ingen endringer å lagre.';
            if (typeof window.loadMembers === 'function') await window.loadMembers();
            document.dispatchEvent(new CustomEvent('member-customer:updated', {detail:{memberId:editor.memberId, profile:result.profile}}));
            closeEditor(editor, true);
        } catch (error) {
            editor.status.textContent = error.message || 'Kundeprofilen kunne ikke lagres. Endringene dine er beholdt.';
            editor.form.querySelector('[data-profile-retry]')?.remove();
        } finally {
            setBusy(editor, false);
        }
    }

    async function open(memberId, opener) {
        if (!memberId || current?.saving) return false;
        if (current && !closeEditor(current)) return false;
        const editor = createEditor(memberId);
        editor.opener = opener || document.activeElement;
        current = editor;
        editor.form.addEventListener('submit', event => save(editor, event));
        editor.form.querySelector('[data-profile-cancel]').addEventListener('click', () => closeEditor(editor));

        if (window.PortalWorkspace?.showTemporary) {
            const name = opener?.closest('tr')?.querySelector('[data-field="first_name"]')?.textContent || '';
            const membershipSurface = document.getElementById('membership-members');
            const previewDialog = document.getElementById('pwp-dialog');
            const previewBody = document.getElementById('pwp-dialog-body');
            const returnToMembership = Boolean(previewDialog?.open && membershipSurface && previewBody?.contains(membershipSurface));
            const returnTitle = document.getElementById('pwp-dialog-title')?.textContent.trim() || 'Medlemmer';
            if (!window.PortalWorkspace.showTemporary(editor.host, `Kundeprofil${name ? ` · ${name}` : ''}`, {
                beforeClose:() => canClose(editor),
                preserveContext:returnToMembership,
                transient:returnToMembership,
                onClose:() => {
                    if (current === editor) current = null;
                    if (returnToMembership && membershipSurface?.isConnected) {
                        // A different action may be replacing this dialog. Do not
                        // remount a list from inside the workspace's close cycle.
                        queueMicrotask(() => {
                            if (!previewDialog?.open && !current && membershipSurface.isConnected) {
                                window.PortalWorkspace.show(membershipSurface, returnTitle);
                            }
                        });
                    }
                }
            })) {
                current = null;
                return false;
            }
        } else {
            if (document.querySelector('.modal.show, .modal[style*="display: block"]')) {
                current = null;
                window.alert('Lukk det åpne vinduet før du redigerer kundeprofilen.');
                return false;
            }
            ensureFallbackModal(editor);
        }
        await loadProfile(editor);
        return true;
    }

    window.MemberCustomerProfile = {open};
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && current && !document.body.classList.contains('portal-wpreview')) {
            closeEditor(current);
        }
    });
})();
