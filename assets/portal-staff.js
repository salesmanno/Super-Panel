/* Tenant-scoped staff profile modal for self and supervisor in expwebpreview. */
(() => {
    'use strict';
    const readData = () => {
        try { return JSON.parse(document.getElementById('pwp-data')?.textContent || '{}'); }
        catch { return {}; }
    };
    const initialData = readData();
    if (!initialData.experimental) return;

    const fieldDefs = [
        {key:'first_name', label:'Fornavn', type:'text', max:255, required:true},
        {key:'last_name', label:'Etternavn', type:'text', max:255, required:true},
        {key:'email', label:'E-post', type:'email', max:255, required:true},
        {key:'phone', label:'Telefon', type:'tel', max:50, required:false},
        {key:'job_title', label:'Stilling', type:'text', max:100, required:false},
        {key:'department', label:'Avdeling', type:'text', max:100, required:false},
        {key:'address_street', label:'Gateadresse', type:'text', max:255, required:false},
        {key:'address_zip', label:'Postnummer', type:'text', max:50, required:false},
        {key:'address_city', label:'Poststed', type:'text', max:100, required:false},
        {key:'address_country', label:'Land', type:'text', max:100, required:false},
        {key:'emergency_contact_name', label:'Nødkontakt (navn)', type:'text', max:255, required:false},
        {key:'emergency_contact_phone', label:'Nødkontakt (telefon)', type:'tel', max:50, required:false},
    ];

    const node = (tag, text, className) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (className) el.className = className;
        return el;
    };

    async function request(body, query = '') {
        const data = readData();
        const response = await fetch('/api/portal_staff.php' + query, body ? {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            credentials: 'same-origin',
            body: JSON.stringify({...body, csrf_token: data.payment_csrf})
        } : {credentials: 'same-origin', cache: 'no-store'});
        const result = await response.json();
        if (!response.ok || !result.success) throw Error(result.message || 'Kunne ikke hente ansattopplysninger.');
        return result;
    }

    async function mount(host) {
        host.replaceChildren(node('p', 'Henter ansatte …'));
        try {
            const result = await request();
            const toolbar = node('div', undefined, 'portal-staff-toolbar');
            const add = node('button', 'Legg til ansatt');
            add.type = 'button';
            add.onclick = () => open();
            toolbar.append(node('h2', 'Ansatte'), add);
            const list = node('div');
            list.id = 'portal-staff-list';
            for (const person of result.staff || []) {
                const card = node('article', undefined, 'portal-staff-card');
                const name = [person.first_name, person.last_name].filter(Boolean).join(' ');
                card.append(
                    node('h3', name),
                    node('p', person.job_title || 'Ingen stilling oppgitt'),
                    node('p', person.email || ''),
                    node('p', Number(person.is_active) === 1 ? 'Aktiv' : 'Inaktiv')
                );
                const gear = node('button', undefined, 'portal-staff-gear');
                gear.type = 'button';
                gear.innerHTML = '<i class="bi bi-gear" aria-hidden="true"></i>';
                gear.setAttribute('aria-label', 'Administrer ' + name);
                gear.onclick = () => open(String(person.id));
                card.append(gear);
                list.append(card);
            }
            if (!(result.staff || []).length) {
                list.append(node('p', 'Ingen ansatte registrert. Legg til den første ansatte ovenfor.'));
            }
            host.replaceChildren(toolbar, list);
        } catch (error) {
            const retry = node('button', 'Prøv igjen');
            retry.type = 'button';
            retry.onclick = () => mount(host);
            host.replaceChildren(node('p', error.message), retry);
        }
    }

    function renderAccountSection(section, profile, onProfileUpdated) {
        section.replaceChildren();
        section.append(node('h3', 'Super-bruker og tilgang'));
        const account = profile.account;
        if (!account) {
            section.append(node('p', 'Denne ansatte har ingen tilknyttet Super-bruker (innlogging).', 'portal-staff-muted'));
            return;
        }

        const meta = node('div', undefined, 'portal-staff-account-meta');
        meta.append(
            node('p', 'Brukernavn: ' + (account.username || '—') + (account.is_active ? ' · Aktiv' : ' · Inaktiv')),
            node('p', 'Firmaveileder (tenant_supervisor): ' + (account.tenant_supervisor === 1 ? '1 (Ja)' : '0 (Nei)'))
        );
        section.append(meta);

        if (profile.can_transfer_supervisor) {
            const transferBox = node('div', undefined, 'portal-staff-transfer');
            const transferText = node('p', 'Overfør firmaveiledertilgang til denne ansatte. Din konto settes til 0 (Nei) og mottakeren settes til 1 (Ja).');
            const transferBtn = node('button', 'Overfør firmaveiledertilgang', 'portal-staff-btn-warn');
            transferBtn.type = 'button';
            const transferStatus = node('p');
            transferStatus.setAttribute('role', 'status');
            transferBtn.addEventListener('click', async () => {
                const name = [profile.staff.first_name, profile.staff.last_name].filter(Boolean).join(' ') || account.username;
                if (!window.confirm('Overføre firmaveiledertilgang (tenant_supervisor) til ' + name + '?\n\nDin egen konto settes til 0 (Nei) og denne ansatte settes til 1 (Ja).')) return;
                transferBtn.disabled = true;
                transferStatus.textContent = 'Overfører firmaveiledertilgang …';
                try {
                    const saved = await request({action: 'transfer_supervisor', id: String(profile.staff.id)});
                    const dataEl = document.getElementById('pwp-data');
                    if (dataEl) {
                        const fresh = readData();
                        fresh.is_supervisor = false;
                        fresh.can_manage_company = false;
                        dataEl.textContent = JSON.stringify(fresh);
                    }
                    document.dispatchEvent(new CustomEvent('portal:content-committed'));
                    document.dispatchEvent(new CustomEvent('portal:staff-updated'));
                    transferStatus.textContent = saved.message || 'Firmaveiledertilgangen er overført.';
                    if (saved.profile) {
                        onProfileUpdated(saved.profile);
                    } else {
                        transferBtn.remove();
                    }
                } catch (error) {
                    transferBtn.disabled = false;
                    transferStatus.textContent = error.message;
                }
            });
            transferBox.append(transferText, transferBtn, transferStatus);
            section.append(transferBox);
        }

        const modHeading = node('h4', 'Modultilgang');
        section.append(modHeading);

        if (account.tenant_supervisor === 1) {
            section.append(node('p', 'Firmaveileder (1) har automatisk tilgang til alle bedriftens aktive moduler.', 'portal-staff-muted'));
            const pills = node('div', undefined, 'portal-staff-modules');
            for (const mod of profile.modules || []) {
                pills.append(node('span', mod.name, 'portal-staff-pill'));
            }
            if ((profile.modules || []).length) section.append(pills);
            return;
        }

        if (profile.can_manage_modules) {
            const delegatable = (profile.modules || []).filter(m => m.delegatable);
            if (!delegatable.length) {
                section.append(node('p', 'Ingen delegerbare moduler tilgjengelig i bedriftens modulutvalg.', 'portal-staff-muted'));
                return;
            }
            const summary = node('p', '', 'portal-staff-muted');
            const updateSummary = () => {
                const count = delegatable.filter(m => (account.modules || []).includes(String(m.id))).length;
                summary.textContent = `Valgt ${count} av ${delegatable.length} tilgjengelige moduler i bedriftens modulutvalg.`;
            };
            updateSummary();

            const bulkRow = node('div', undefined, 'paw-actions portal-staff-module-bulk');
            const grantAllBtn = node('button', 'Tildel alle');
            grantAllBtn.type = 'button';
            const revokeAllBtn = node('button', 'Fjern alle');
            revokeAllBtn.type = 'button';
            bulkRow.append(grantAllBtn, revokeAllBtn);

            const list = node('div', undefined, 'portal-staff-modules');
            const feedback = node('p');
            feedback.setAttribute('role', 'status');
            let busy = false;
            const setBusy = flag => {
                busy = flag;
                list.querySelectorAll('input').forEach(input => { input.disabled = flag; });
                grantAllBtn.disabled = flag;
                revokeAllBtn.disabled = flag;
            };
            const checkboxes = new Map();

            const applyBulk = async moduleIds => {
                if (busy) return;
                setBusy(true);
                feedback.textContent = 'Lagrer modultilganger …';
                try {
                    const saved = await request({
                        action: 'modules_set',
                        id: String(profile.staff.id),
                        module_ids: moduleIds
                    });
                    const nextModules = saved.profile?.account?.modules;
                    if (!Array.isArray(nextModules)) throw Error('Lagret modultilgang kunne ikke bekreftes.');
                    account.modules = nextModules;
                    for (const [mid, cb] of checkboxes.entries()) cb.checked = nextModules.includes(mid);
                    updateSummary();
                    feedback.textContent = saved.message || 'Modultilgangene er oppdatert.';
                    document.dispatchEvent(new CustomEvent('portal:content-committed'));
                } catch (error) {
                    feedback.textContent = error.message;
                } finally {
                    setBusy(false);
                }
            };

            grantAllBtn.addEventListener('click', () => applyBulk(delegatable.map(m => String(m.id))));
            revokeAllBtn.addEventListener('click', () => applyBulk([]));

            for (const mod of delegatable) {
                const label = node('label');
                const check = node('input');
                check.type = 'checkbox';
                check.checked = (account.modules || []).includes(String(mod.id));
                checkboxes.set(String(mod.id), check);
                check.addEventListener('change', async () => {
                    if (busy) return;
                    setBusy(true);
                    const selected = check.checked;
                    feedback.textContent = 'Lagrer modultilgang …';
                    try {
                        const saved = await request({
                            action: selected ? 'module_grant' : 'module_revoke',
                            id: String(profile.staff.id),
                            module_id: String(mod.id)
                        });
                        const nextModules = saved.profile?.account?.modules;
                        if (!Array.isArray(nextModules) || nextModules.includes(String(mod.id)) !== selected) {
                            throw Error('Lagret modultilgang samsvarer ikke. Åpne profilen på nytt.');
                        }
                        account.modules = nextModules;
                        updateSummary();
                        feedback.textContent = mod.name + (selected ? ' er aktivert.' : ' er fjernet.');
                        document.dispatchEvent(new CustomEvent('portal:content-committed'));
                    } catch (error) {
                        check.checked = !selected;
                        feedback.textContent = error.message;
                    } finally {
                        setBusy(false);
                    }
                });
                label.append(check, node('span', mod.name));
                list.append(label);
            }
            section.append(summary, bulkRow, list, feedback);
        } else {
            const granted = (profile.modules || []).filter(m => (account.modules || []).includes(String(m.id)));
            if (!granted.length) {
                section.append(node('p', 'Ingen tildelte moduler.', 'portal-staff-muted'));
            } else {
                const pills = node('div', undefined, 'portal-staff-modules');
                for (const mod of granted) pills.append(node('span', mod.name, 'portal-staff-pill'));
                section.append(pills);
            }
        }
    }

    function renderPasswordSection(section, profile) {
        section.replaceChildren();
        if (!profile.account || (!profile.can_change_own_password && !profile.can_manage_password)) return;
        section.append(node('h3', 'Passord'));
        const status = node('p');
        status.setAttribute('role', 'status');

        if (profile.can_change_own_password) {
            const form = node('form', undefined, 'portal-staff-form portal-staff-password-form');
            const currentLabel = node('label', 'Nåværende passord');
            const currentInput = node('input');
            currentInput.type = 'password';
            currentInput.autocomplete = 'current-password';
            currentInput.required = true;
            currentLabel.append(currentInput);

            const nextLabel = node('label', 'Nytt passord (minst 12 tegn)');
            const nextInput = node('input');
            nextInput.type = 'password';
            nextInput.autocomplete = 'new-password';
            nextInput.minLength = 12;
            nextInput.maxLength = 72;
            nextInput.required = true;
            nextLabel.append(nextInput);

            const confirmLabel = node('label', 'Bekreft nytt passord');
            const confirmInput = node('input');
            confirmInput.type = 'password';
            confirmInput.autocomplete = 'new-password';
            confirmInput.minLength = 12;
            confirmInput.maxLength = 72;
            confirmInput.required = true;
            confirmLabel.append(confirmInput);

            const actions = node('div', undefined, 'staff-wide paw-actions');
            const btn = node('button', 'Oppdater passord');
            btn.type = 'submit';
            actions.append(btn);
            form.append(currentLabel, nextLabel, confirmLabel, actions);

            form.addEventListener('submit', async event => {
                event.preventDefault();
                if (!form.reportValidity()) return;
                if (nextInput.value !== confirmInput.value) {
                    status.textContent = 'Passordene stemmer ikke overens.';
                    return;
                }
                btn.disabled = true;
                status.textContent = 'Oppdaterer passord …';
                try {
                    const saved = await request({
                        action: 'change_password',
                        id: String(profile.staff.id),
                        current_password: currentInput.value,
                        new_password: nextInput.value,
                        confirm_password: confirmInput.value
                    });
                    form.reset();
                    status.textContent = saved.message || 'Passordet ditt er oppdatert.';
                } catch (error) {
                    status.textContent = error.message;
                } finally {
                    btn.disabled = false;
                }
            });
            section.append(form, status);
            return;
        }

        if (profile.can_manage_password) {
            const reqActions = node('div', undefined, 'paw-actions portal-staff-reset-row');
            const reqBtn = node('button', 'Forespør passordskifte på e-post');
            reqBtn.type = 'button';
            reqBtn.addEventListener('click', async () => {
                reqBtn.disabled = true;
                status.textContent = 'Sender forespørsel om passordskifte …';
                try {
                    const saved = await request({
                        action: 'request_password_reset',
                        id: String(profile.staff.id)
                    });
                    status.textContent = saved.message || 'Forespørsel om passordskifte er sendt.';
                } catch (error) {
                    status.textContent = error.message;
                } finally {
                    reqBtn.disabled = false;
                }
            });
            reqActions.append(reqBtn);

            const form = node('form', undefined, 'portal-staff-form portal-staff-password-form');
            const nextLabel = node('label', 'Eller sett nytt passord direkte (minst 12 tegn)', 'staff-wide');
            const nextInput = node('input');
            nextInput.type = 'password';
            nextInput.autocomplete = 'new-password';
            nextInput.minLength = 12;
            nextInput.maxLength = 72;
            nextInput.required = true;
            nextLabel.append(nextInput);
            const actions = node('div', undefined, 'staff-wide paw-actions');
            const setBtn = node('button', 'Sett nytt passord');
            setBtn.type = 'submit';
            actions.append(setBtn);
            form.append(nextLabel, actions);

            form.addEventListener('submit', async event => {
                event.preventDefault();
                if (!form.reportValidity()) return;
                setBtn.disabled = true;
                status.textContent = 'Lagrer nytt passord …';
                try {
                    const saved = await request({
                        action: 'set_password',
                        id: String(profile.staff.id),
                        new_password: nextInput.value
                    });
                    form.reset();
                    status.textContent = saved.message || 'Nytt passord er lagret.';
                } catch (error) {
                    status.textContent = error.message;
                } finally {
                    setBtn.disabled = false;
                }
            });
            section.append(reqActions, form, status);
        }
    }

    function formatNorwegianDateTime(raw) {
        if (!raw) return '';
        const match = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
        if (match) return `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}`;
        return String(raw);
    }

    function renderActivitySection(section, profile) {
        section.replaceChildren();
        if (!profile.viewer_is_supervisor) return;
        const items = Array.isArray(profile.activity) ? profile.activity : [];
        const total = Number(profile.activity_total || items.length);
        const header = node('div', undefined, 'portal-staff-activity-head');
        header.append(node('h3', 'Utførte hendelser'));
        if (total > 0) {
            const countText = total > items.length
                ? `Viser nyeste ${items.length} av ${total} hendelser`
                : `${total} ${total === 1 ? 'hendelse' : 'hendelser'}`;
            header.append(node('span', countText, 'portal-staff-muted'));
        }
        section.append(header);

        if (!items.length) {
            section.append(node('p', profile.account
                ? 'Ingen registrerte hendelser utført av denne ansatte.'
                : 'Ingen tilknyttet Super-bruker, så ingen portalhendelser er registrert.', 'portal-staff-muted'));
            return;
        }

        const modules = [...new Map(items.map(item => [item.module || '', item.module_label || 'System'])).entries()];
        let selectedModule = '';
        const list = node('ul', undefined, 'portal-staff-activity-list');

        const draw = () => {
            list.replaceChildren();
            const visible = selectedModule ? items.filter(item => (item.module || '') === selectedModule) : items;
            for (const entry of visible) {
                const li = node('li', undefined, 'portal-staff-activity-item');
                const top = node('div', undefined, 'portal-staff-activity-top');
                top.append(
                    node('span', entry.module_label || 'System', 'portal-staff-pill'),
                    node('time', formatNorwegianDateTime(entry.performed_at), 'portal-staff-muted')
                );
                const desc = [entry.action_label || entry.action, entry.resource_name || entry.resource_label]
                    .filter(Boolean).join(' · ');
                li.append(top, node('p', desc));
                list.append(li);
            }
        };

        if (modules.length > 1) {
            const filterWrap = node('label', 'Filtrer på modul', 'portal-staff-activity-filter');
            const select = document.createElement('select');
            const allOpt = document.createElement('option');
            allOpt.value = '';
            allOpt.textContent = 'Alle moduler';
            select.append(allOpt);
            for (const [key, label] of modules) {
                const opt = document.createElement('option');
                opt.value = key;
                opt.textContent = label;
                select.append(opt);
            }
            select.addEventListener('change', () => {
                selectedModule = select.value;
                draw();
            });
            filterWrap.append(select);
            section.append(filterWrap);
        }

        draw();
        section.append(list);
    }

    let opening = 0;
    async function open(id = null) {
        const revision = ++opening;
        let profile = null;
        if (id) {
            try {
                const res = await request(null, '?id=' + encodeURIComponent(String(id)));
                profile = res.profile;
            } catch (error) {
                window.alert(error.message);
                return;
            }
            if (revision !== opening) return;
            if (!profile || !profile.staff) {
                window.alert('Den ansatte finnes ikke i denne bedriften.');
                return;
            }
        }

        let person = profile?.staff || null;
        const host = node('section', undefined, 'portal-staff-modal');
        const form = node('form', undefined, 'portal-staff-form');
        const status = node('p');
        status.setAttribute('role', 'status');
        const inputs = {};
        let pending = false, baseline = '';
        const signature = () => JSON.stringify(Object.values(inputs).map(input => input.value));
        const canClose = () => !pending && (signature() === baseline || window.confirm('Forkaste ulagrede ansattendringer?'));
        const modalTitle = !person ? 'Legg til ansatt' : (profile.is_self ? 'Min ansattprofil' : 'Ansattprofil');

        if (!window.PortalWorkspace.showTemporary(host, modalTitle, {
            beforeClose: canClose,
            onClose: () => {}
        })) return;

        for (const def of fieldDefs) {
            if (person && !(def.key in person)) continue;
            const label = node('label', def.label);
            const input = node('input');
            input.name = def.key;
            input.type = def.type;
            input.maxLength = def.max;
            input.required = def.required;
            input.value = person?.[def.key] || '';
            inputs[def.key] = input;
            label.append(input);
            form.append(label);
        }

        const actions = node('div', undefined, 'staff-wide paw-actions');
        const save = node('button', person ? 'Lagre endringer' : 'Lagre ansatt');
        save.type = 'submit';
        actions.append(save);

        const remove = node('button', 'Inaktiver ansatt');
        remove.type = 'button';
        if (profile?.can_deactivate) actions.append(remove);

        form.append(actions);
        host.append(form, status);
        baseline = signature();

        const accountSection = node('section', undefined, 'portal-staff-section');
        const passwordSection = node('section', undefined, 'portal-staff-section');
        const activitySection = node('section', undefined, 'portal-staff-section');
        if (profile) {
            const refreshSections = nextProfile => {
                profile = nextProfile;
                person = nextProfile.staff;
                renderAccountSection(accountSection, profile, refreshSections);
                renderPasswordSection(passwordSection, profile);
                renderActivitySection(activitySection, profile);
                if (!profile.can_deactivate && remove.isConnected) remove.remove();
            };
            host.append(accountSection, passwordSection, activitySection);
            refreshSections(profile);
        }

        async function persist(action) {
            if (pending) return;
            pending = true;
            form.querySelectorAll('button,input').forEach(el => { el.disabled = true; });
            status.textContent = 'Lagrer …';
            try {
                const state = await request({
                    action,
                    id: person?.id || '',
                    version: person?.version,
                    values: Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]))
                });
                if (state.profile) {
                    profile = state.profile;
                    person = state.profile.staff;
                } else if (state.staff) {
                    person = state.staff.find(row => String(row.id) === String(state.id)) || person;
                }
                baseline = signature();
                status.textContent = state.changed ? 'Ansattendringen er lagret.' : 'Ingen endringer å lagre.';
                if (action === 'deactivate') remove.remove();
                document.dispatchEvent(new CustomEvent('portal:staff-updated'));
            } catch (error) {
                status.textContent = error.message;
            } finally {
                pending = false;
                form.querySelectorAll('button,input').forEach(el => { el.disabled = false; });
            }
        }

        form.onsubmit = event => {
            event.preventDefault();
            if (form.reportValidity()) persist(person ? 'update' : 'create');
        };
        remove.onclick = () => {
            if (window.confirm('Inaktivere denne ansatte? Tilknyttede innlogginger deaktiveres også. Historikken beholdes.')) {
                persist('deactivate');
            }
        };
    }

    window.PortalStaff = {mount, open};
    document.addEventListener('portal:staff-updated', () => {
        document.querySelectorAll('[data-portal-staff-host]').forEach(host => mount(host));
    });
})();
