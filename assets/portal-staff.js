/* Compact, tabbed staff profile modal for self and supervisor in expwebpreview. */
(() => {
    'use strict';
    const readData = () => {
        try { return JSON.parse(document.getElementById('pwp-data')?.textContent || '{}'); }
        catch { return {}; }
    };
    const initialData = readData();
    if (!initialData.experimental) return;

    const primaryFields = [
        {key:'first_name', label:'Fornavn', type:'text', max:255, required:true},
        {key:'last_name', label:'Etternavn', type:'text', max:255, required:true},
        {key:'email', label:'E-post', type:'email', max:255, required:true},
        {key:'phone', label:'Telefon', type:'tel', max:50, required:false},
        {key:'job_title', label:'Stilling', type:'text', max:100, required:false},
        {key:'department', label:'Avdeling', type:'text', max:100, required:false},
    ];
    const addressFields = [
        {key:'address_street', label:'Gateadresse', type:'text', max:255, span:'full'},
        {key:'address_zip', label:'Postnr.', type:'text', max:50, span:'zip'},
        {key:'address_city', label:'Poststed', type:'text', max:100, span:'city'},
        {key:'address_country', label:'Land', type:'text', max:100, span:'country'},
    ];
    const emergencyFields = [
        {key:'emergency_contact_name', label:'Nødkontakt (navn)', type:'text', max:255},
        {key:'emergency_contact_phone', label:'Nødkontakt (telefon)', type:'tel', max:50},
    ];

    const node = (tag, text, className) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (className) el.className = className;
        return el;
    };

    function initialsOf(person) {
        const a = (person?.first_name || '').trim()[0] || '';
        const b = (person?.last_name || '').trim()[0] || '';
        return (a + b).toUpperCase() || '?';
    }

    function formatNorwegianDateTime(raw) {
        if (!raw) return '';
        const match = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
        if (match) return `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}`;
        return String(raw);
    }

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
            toolbar.append(node('h2', 'Ansatte'));
            const list = node('div');
            list.id = 'portal-staff-list';
            if (readData().is_supervisor === true) {
                const createCard = node('button', undefined, 'portal-staff-card portal-staff-create-card');
                createCard.type = 'button';
                createCard.setAttribute('aria-label', 'Opprett ny ansatt');
                createCard.append(
                    node('span', '+', 'portal-staff-create-icon'),
                    node('strong', 'Opprett ny ansatt'),
                    node('p', 'Legg til en ansatt i bedriften.')
                );
                createCard.onclick = () => open();
                list.append(createCard);
            }
            for (const person of result.staff || []) {
                const card = node('article', undefined, 'portal-staff-card');
                const name = [person.first_name, person.last_name].filter(Boolean).join(' ');
                card.append(
                    node('h3', name),
                    node('p', person.job_title || 'Ingen stilling oppgitt'),
                    node('p', person.email || ''),
                    node('p', Number(person.is_active) === 1 ? 'Aktiv' : 'Inaktiv')
                );
                if (Number(person.noreply_recipient) === 1) {
                    const cardBadges = node('div', undefined, 'portal-staff-card-badges');
                    cardBadges.append(node('span', 'noreply_recipient', 'ps-badge ps-badge-accent'));
                    card.append(cardBadges);
                }
                const gear = node('button', undefined, 'portal-staff-gear');
                gear.type = 'button';
                gear.innerHTML = '<i class="bi bi-gear" aria-hidden="true"></i>';
                gear.setAttribute('aria-label', 'Administrer ' + name);
                gear.onclick = () => open(String(person.id));
                card.append(gear);
                list.append(card);
            }
            if (!(result.staff || []).length) {
                list.append(node('p', 'Ingen ansatte registrert.'));
            }
            host.replaceChildren(toolbar, list);
        } catch (error) {
            const retry = node('button', 'Prøv igjen');
            retry.type = 'button';
            retry.onclick = () => mount(host);
            host.replaceChildren(node('p', error.message), retry);
        }
    }

    function renderHeader(headerEl, profile) {
        headerEl.replaceChildren();
        const person = profile.staff;
        const name = [person.first_name, person.last_name].filter(Boolean).join(' ') || 'Ansatt';
        const sub = [person.job_title, person.department].filter(Boolean).join(' · ') || person.email || '';

        const avatar = node('div', initialsOf(person), 'ps-avatar');
        avatar.setAttribute('aria-hidden', 'true');
        const info = node('div', undefined, 'ps-head-info');
        info.append(node('h3', name));
        if (sub) info.append(node('p', sub));

        const badges = node('div', undefined, 'ps-head-badges');
        badges.append(node('span', Number(person.is_active) === 1 ? 'Aktiv' : 'Inaktiv',
            Number(person.is_active) === 1 ? 'ps-badge ps-badge-ok' : 'ps-badge ps-badge-muted'));
        if (profile.account) {
            const sup = profile.account.tenant_supervisor === 1;
            badges.append(node('span', sup ? 'Veileder · 1 (Ja)' : 'Veileder · 0 (Nei)',
                sup ? 'ps-badge ps-badge-accent' : 'ps-badge'));
            if (profile.account.username) badges.append(node('span', '@' + profile.account.username, 'ps-badge ps-badge-muted'));
        } else {
            badges.append(node('span', 'Uten Super-bruker', 'ps-badge ps-badge-muted'));
        }
        if (Number(person.noreply_recipient) === 1) {
            badges.append(node('span', 'Noreply-mottaker', 'ps-badge ps-badge-accent'));
        }
        info.append(badges);
        headerEl.append(avatar, info);
    }

    function renderAccessPane(pane, profile, onProfileUpdated) {
        pane.replaceChildren();
        const account = profile.account;
        if (!account) {
            pane.append(node('p', 'Denne ansatte har ingen tilknyttet Super-bruker (innlogging).', 'portal-staff-muted'));
            return;
        }

        // Compact supervisor status & optional transfer bar
        const supCard = node('div', undefined, 'ps-card');
        const supRow = node('div', undefined, 'ps-card-row');
        const supLeft = node('div');
        supLeft.append(
            node('strong', 'Firmaveileder (tenant_supervisor)'),
            node('p', account.tenant_supervisor === 1
                ? '1 (Ja) · Har automatisk alle bedriftens aktive moduler.'
                : '0 (Nei) · Tilgang styres av tildelte moduler nedenfor.', 'portal-staff-muted')
        );
        supRow.append(supLeft);
        supCard.append(supRow);

        if (profile.can_transfer_supervisor) {
            const transferBtn = node('button', 'Overfør veiledertilgang', 'ps-btn ps-btn-warn');
            transferBtn.type = 'button';
            const transferStatus = node('p', '', 'ps-status');
            transferStatus.setAttribute('role', 'status');
            transferBtn.addEventListener('click', async () => {
                const name = [profile.staff.first_name, profile.staff.last_name].filter(Boolean).join(' ') || account.username;
                if (!window.confirm('Overføre firmaveiledertilgang (tenant_supervisor) til ' + name + '?\n\nDin egen konto settes til 0 (Nei) og denne ansatte settes til 1 (Ja).')) return;
                transferBtn.disabled = true;
                transferStatus.textContent = 'Overfører …';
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
                    if (saved.profile) onProfileUpdated(saved.profile);
                    else transferBtn.remove();
                } catch (error) {
                    transferBtn.disabled = false;
                    transferStatus.textContent = error.message;
                }
            });
            supRow.append(transferBtn);
            supCard.append(transferStatus);
        }
        pane.append(supCard);

        // Modules card
        const modCard = node('div', undefined, 'ps-card');
        const modHead = node('div', undefined, 'ps-card-head');
        const modTitleWrap = node('div');
        modTitleWrap.append(node('strong', 'Modultilgang'));
        const summary = node('span', '', 'portal-staff-muted');
        modTitleWrap.append(summary);
        modHead.append(modTitleWrap);
        modCard.append(modHead);

        if (account.tenant_supervisor === 1) {
            summary.textContent = ` · Alle ${(profile.modules || []).length} aktive moduler`;
            const chips = node('div', undefined, 'ps-chips');
            for (const mod of profile.modules || []) chips.append(node('span', mod.name, 'portal-staff-pill'));
            if ((profile.modules || []).length) modCard.append(chips);
        } else if (profile.can_manage_modules) {
            const delegatable = (profile.modules || []).filter(m => m.delegatable);
            if (!delegatable.length) {
                modCard.append(node('p', 'Ingen delegerbare moduler i bedriftens modulutvalg.', 'portal-staff-muted'));
            } else {
                const updateSummary = () => {
                    const count = delegatable.filter(m => (account.modules || []).includes(String(m.id))).length;
                    summary.textContent = ` · Valgt ${count} av ${delegatable.length} i bedriftens utvalg`;
                };
                updateSummary();

                const bulkActions = node('div', undefined, 'ps-inline-links');
                const grantAllBtn = node('button', 'Tildel alle', 'ps-link-btn');
                grantAllBtn.type = 'button';
                const revokeAllBtn = node('button', 'Fjern alle', 'ps-link-btn');
                revokeAllBtn.type = 'button';
                bulkActions.append(grantAllBtn, revokeAllBtn);
                modHead.append(bulkActions);

                const list = node('div', undefined, 'portal-staff-modules ps-chips');
                const feedback = node('p', '', 'ps-status');
                feedback.setAttribute('role', 'status');
                let busy = false;
                const checkboxes = new Map();
                const setBusy = flag => {
                    busy = flag;
                    list.querySelectorAll('input').forEach(input => { input.disabled = flag; });
                    grantAllBtn.disabled = flag;
                    revokeAllBtn.disabled = flag;
                };

                const applyBulk = async moduleIds => {
                    if (busy) return;
                    setBusy(true);
                    feedback.textContent = 'Lagrer …';
                    try {
                        const saved = await request({
                            action: 'modules_set',
                            id: String(profile.staff.id),
                            module_ids: moduleIds
                        });
                        const nextModules = saved.profile?.account?.modules;
                        if (!Array.isArray(nextModules)) throw Error('Lagret modultilgang kunne ikke bekreftes.');
                        account.modules = nextModules;
                        for (const [mid, cb] of checkboxes.entries()) {
                            cb.checked = nextModules.includes(mid);
                            cb.closest('label')?.classList.toggle('is-active', cb.checked);
                        }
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
                    const label = node('label', undefined, 'ps-chip-toggle');
                    const check = node('input');
                    check.type = 'checkbox';
                    check.checked = (account.modules || []).includes(String(mod.id));
                    label.classList.toggle('is-active', check.checked);
                    checkboxes.set(String(mod.id), check);
                    check.addEventListener('change', async () => {
                        if (busy) return;
                        setBusy(true);
                        const selected = check.checked;
                        label.classList.toggle('is-active', selected);
                        feedback.textContent = 'Lagrer …';
                        try {
                            const saved = await request({
                                action: selected ? 'module_grant' : 'module_revoke',
                                id: String(profile.staff.id),
                                module_id: String(mod.id)
                            });
                            const nextModules = saved.profile?.account?.modules;
                            if (!Array.isArray(nextModules) || nextModules.includes(String(mod.id)) !== selected) {
                                throw Error('Lagret modultilgang samsvarer ikke.');
                            }
                            account.modules = nextModules;
                            updateSummary();
                            feedback.textContent = mod.name + (selected ? ' er aktivert.' : ' er fjernet.');
                            document.dispatchEvent(new CustomEvent('portal:content-committed'));
                        } catch (error) {
                            check.checked = !selected;
                            label.classList.toggle('is-active', check.checked);
                            feedback.textContent = error.message;
                        } finally {
                            setBusy(false);
                        }
                    });
                    label.append(check, node('span', mod.name));
                    list.append(label);
                }
                modCard.append(list, feedback);
            }
        } else {
            const granted = (profile.modules || []).filter(m => (account.modules || []).includes(String(m.id)));
            summary.textContent = ` · ${granted.length} tildelt`;
            if (!granted.length) {
                modCard.append(node('p', 'Ingen tildelte moduler.', 'portal-staff-muted'));
            } else {
                const chips = node('div', undefined, 'ps-chips');
                for (const mod of granted) chips.append(node('span', mod.name, 'portal-staff-pill'));
                modCard.append(chips);
            }
        }
        pane.append(modCard);

        // Password card
        if (profile.can_change_own_password || profile.can_manage_password) {
            const pwCard = node('div', undefined, 'ps-card');
            pwCard.append(node('strong', 'Passord'));
            const status = node('p', '', 'ps-status');
            status.setAttribute('role', 'status');

            if (profile.can_change_own_password) {
                const form = node('form', undefined, 'ps-grid ps-grid-3 portal-staff-password-form');
                const mkPw = (labelText, ac, min) => {
                    const l = node('label', labelText, 'ps-field');
                    const i = node('input');
                    i.type = 'password';
                    i.autocomplete = ac;
                    i.required = true;
                    if (min) { i.minLength = min; i.maxLength = 72; }
                    l.append(i);
                    return [l, i];
                };
                const [curL, curI] = mkPw('Nåværende', 'current-password', 0);
                const [newL, newI] = mkPw('Nytt (min. 12 tegn)', 'new-password', 12);
                const [conL, conI] = mkPw('Bekreft nytt', 'new-password', 12);
                const btn = node('button', 'Oppdater passord', 'ps-btn ps-btn-primary');
                btn.type = 'submit';
                const foot = node('div', undefined, 'ps-form-foot ps-span-full');
                foot.append(btn, status);
                form.append(curL, newL, conL, foot);
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    if (!form.reportValidity()) return;
                    if (newI.value !== conI.value) { status.textContent = 'Passordene stemmer ikke overens.'; return; }
                    btn.disabled = true;
                    status.textContent = 'Oppdaterer …';
                    try {
                        const saved = await request({
                            action: 'change_password',
                            id: String(profile.staff.id),
                            current_password: curI.value,
                            new_password: newI.value,
                            confirm_password: conI.value
                        });
                        form.reset();
                        status.textContent = saved.message || 'Passordet ditt er oppdatert.';
                    } catch (error) {
                        status.textContent = error.message;
                    } finally {
                        btn.disabled = false;
                    }
                });
                pwCard.append(form);
            } else if (profile.can_manage_password) {
                const row = node('div', undefined, 'ps-card-row ps-pw-actions');
                const reqBtn = node('button', 'Forespør passordskifte på e-post', 'ps-btn');
                reqBtn.type = 'button';
                reqBtn.addEventListener('click', async () => {
                    reqBtn.disabled = true;
                    status.textContent = 'Sender forespørsel …';
                    try {
                        const saved = await request({action: 'request_password_reset', id: String(profile.staff.id)});
                        status.textContent = saved.message || 'Forespørsel om passordskifte er sendt.';
                    } catch (error) {
                        status.textContent = error.message;
                    } finally {
                        reqBtn.disabled = false;
                    }
                });
                row.append(reqBtn);

                const details = node('details', undefined, 'ps-details');
                details.append(node('summary', 'Sett nytt passord direkte'));
                const form = node('form', undefined, 'ps-inline-form');
                const nextInput = node('input');
                nextInput.type = 'password';
                nextInput.autocomplete = 'new-password';
                nextInput.placeholder = 'Nytt passord (minst 12 tegn)';
                nextInput.minLength = 12;
                nextInput.maxLength = 72;
                nextInput.required = true;
                const setBtn = node('button', 'Sett passord', 'ps-btn ps-btn-primary');
                setBtn.type = 'submit';
                form.append(nextInput, setBtn);
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    if (!form.reportValidity()) return;
                    setBtn.disabled = true;
                    status.textContent = 'Lagrer …';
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
                details.append(form);
                pwCard.append(row, details, status);
            }
            pane.append(pwCard);
        }
    }

    function renderActivityPane(pane, profile) {
        pane.replaceChildren();
        if (!profile.viewer_is_supervisor) return;
        const items = Array.isArray(profile.activity) ? profile.activity : [];
        const total = Number(profile.activity_total || items.length);

        const bar = node('div', undefined, 'ps-activity-bar');
        const countText = total === 0
            ? 'Ingen registrerte hendelser'
            : (total > items.length ? `Nyeste ${items.length} av ${total} hendelser` : `${total} ${total === 1 ? 'hendelse' : 'hendelser'}`);
        bar.append(node('span', countText, 'portal-staff-muted'));

        if (!items.length) {
            pane.append(bar, node('p', profile.account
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
                const desc = [entry.action_label || entry.action, entry.resource_name || entry.resource_label]
                    .filter(Boolean).join(' · ');
                li.append(
                    node('span', entry.module_label || 'System', 'portal-staff-pill'),
                    node('span', desc, 'ps-activity-desc'),
                    node('time', formatNorwegianDateTime(entry.performed_at), 'ps-activity-time')
                );
                list.append(li);
            }
        };

        if (modules.length > 1) {
            const filterWrap = node('div', undefined, 'portal-staff-activity-filter');
            const select = document.createElement('select');
            select.setAttribute('aria-label', 'Filtrer hendelser på modul');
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
            select.addEventListener('change', () => { selectedModule = select.value; draw(); });
            filterWrap.append(select);
            bar.append(filterWrap);
        }

        draw();
        pane.append(bar, list);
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
        const host = node('section', undefined, 'portal-staff-modal ps-compact');
        const inputs = {};
        let pending = false, baseline = '';
        const signature = () => JSON.stringify(Object.values(inputs).map(input => input.type === 'checkbox' ? input.checked : input.value));
        const canClose = () => !pending && (signature() === baseline || window.confirm('Forkaste ulagrede ansattendringer?'));
        const modalTitle = !person ? 'Legg til ansatt' : (profile.is_self ? 'Min ansattprofil' : 'Ansattprofil');

        if (!window.PortalWorkspace.showTemporary(host, modalTitle, {
            beforeClose: canClose,
            onClose: () => {}
        })) return;

        // Compact header strip for existing staff
        const headEl = node('header', undefined, 'ps-head');
        if (profile) {
            renderHeader(headEl, profile);
            host.append(headEl);
        }

        // Tab bar when viewing an existing staff member
        const tabBar = node('nav', undefined, 'ps-tabs');
        tabBar.setAttribute('role', 'tablist');
        const profilePane = node('div', undefined, 'ps-pane');
        const accessPane = node('div', undefined, 'ps-pane');
        const activityPane = node('div', undefined, 'ps-pane');
        accessPane.hidden = true;
        activityPane.hidden = true;

        const tabs = [];
        const selectTab = key => {
            for (const t of tabs) {
                const active = t.key === key;
                t.btn.setAttribute('aria-selected', String(active));
                t.btn.classList.toggle('is-active', active);
                t.pane.hidden = !active;
            }
        };

        const addTab = (key, label, paneEl, badgeText = '') => {
            const btn = node('button', undefined, 'ps-tab');
            btn.type = 'button';
            btn.setAttribute('role', 'tab');
            btn.append(node('span', label));
            if (badgeText !== '') btn.append(node('span', badgeText, 'ps-tab-count'));
            btn.addEventListener('click', () => selectTab(key));
            tabBar.append(btn);
            tabs.push({key, btn, pane: paneEl});
            return btn;
        };

        // Build compact profile form
        const form = node('form', undefined, 'portal-staff-form ps-form');
        const status = node('p', '', 'ps-status');
        status.setAttribute('role', 'status');

        const mkField = (def, extraClass = '') => {
            const label = node('label', def.label, ('ps-field ' + extraClass).trim());
            const input = node('input');
            input.name = def.key;
            input.type = def.type || 'text';
            input.maxLength = def.max;
            input.required = Boolean(def.required);
            input.value = person?.[def.key] || '';
            inputs[def.key] = input;
            label.append(input);
            return label;
        };

        const contactGrid = node('div', undefined, 'ps-grid ps-grid-2');
        for (const def of primaryFields) {
            if (person && !(def.key in person)) continue;
            contactGrid.append(mkField(def));
        }
        form.append(contactGrid);

        const availableAddr = addressFields.filter(def => !person || def.key in person);
        if (availableAddr.length) {
            const addrGrid = node('div', undefined, 'ps-addr-grid');
            for (const def of availableAddr) addrGrid.append(mkField(def, 'ps-addr-' + def.span));
            form.append(addrGrid);
        }

        const availableEmg = emergencyFields.filter(def => !person || def.key in person);
        if (availableEmg.length) {
            const hasEmg = availableEmg.some(def => (person?.[def.key] || '').trim() !== '');
            const emgDetails = node('details', undefined, 'ps-details');
            emgDetails.open = hasEmg;
            emgDetails.append(node('summary', 'Nødkontakt'));
            const emgGrid = node('div', undefined, 'ps-grid ps-grid-2');
            for (const def of availableEmg) emgGrid.append(mkField(def));
            emgDetails.append(emgGrid);
            form.append(emgDetails);
        }

        const canEditNoreply = profile
            ? Boolean(profile.can_manage_noreply)
            : (readData().is_supervisor === true || readData().can_manage_company === true);
        const showNoreplyBox = profile
            ? (profile.has_noreply_recipient !== false && (canEditNoreply || Number(person?.noreply_recipient) === 1 || Number(person?.is_active) === 0))
            : canEditNoreply;
        let noreplyBox = null;
        let noreplyHint = null;
        const syncNoreplyUi = () => {
            if (!noreplyBox || !inputs.noreply_recipient) return;
            const checked = Boolean(inputs.noreply_recipient.checked);
            const editable = profile ? Boolean(profile.can_manage_noreply) : canEditNoreply;
            inputs.noreply_recipient.disabled = !editable;
            noreplyBox.classList.toggle('is-active', checked);
            noreplyBox.classList.toggle('is-disabled', !editable);
            if (!noreplyHint) return;
            if (person && Number(person.is_active) !== 1) {
                noreplyHint.textContent = 'Kun aktive ansatte kan velges som noreply-mottaker.';
                return;
            }
            const cur = profile?.current_noreply_recipient || null;
            if (checked) {
                if (cur && person && String(cur.id) !== String(person.id)) {
                    noreplyHint.textContent = `Lagring flytter noreply_recipient fra ${cur.name} til denne ansatte (én per bedrift).`;
                } else {
                    noreplyHint.textContent = 'Valgt som bedriftens noreply-mottaker (én per bedrift).';
                }
            } else if (cur && (!person || String(cur.id) !== String(person.id))) {
                const label = cur.email ? `${cur.name} (${cur.email})` : cur.name;
                noreplyHint.textContent = `Gjeldende mottaker: ${label}. Velger du denne ansatte, flyttes rollen hit.`;
            } else {
                noreplyHint.textContent = 'Én aktiv ansatt per bedrift kan velges som noreply-mottaker.';
            }
        };
        if (showNoreplyBox) {
            noreplyBox = node('label', undefined, 'ps-toggle-box');
            const cb = node('input');
            cb.type = 'checkbox';
            cb.name = 'noreply_recipient';
            cb.checked = Number(person?.noreply_recipient) === 1;
            inputs.noreply_recipient = cb;
            const textWrap = node('span', undefined, 'ps-toggle-text');
            textWrap.append(node('strong', 'Noreply-mottaker (noreply_recipient)'));
            noreplyHint = node('span', '');
            textWrap.append(noreplyHint);
            noreplyBox.append(cb, textWrap);
            cb.addEventListener('change', syncNoreplyUi);
            syncNoreplyUi();
            form.append(noreplyBox);
        }

        const actions = node('div', undefined, 'ps-form-foot');
        const save = node('button', person ? 'Lagre endringer' : 'Lagre ansatt', 'ps-btn ps-btn-primary');
        save.type = 'submit';
        const remove = node('button', 'Inaktiver ansatt', 'ps-btn ps-btn-ghost');
        remove.type = 'button';
        actions.append(save);
        if (profile?.can_deactivate) actions.append(remove);
        actions.append(status);
        form.append(actions);
        profilePane.append(form);
        baseline = signature();

        if (profile) {
            const rebuildTabs = nextProfile => {
                profile = nextProfile;
                person = nextProfile.staff;
                if (inputs.noreply_recipient) {
                    inputs.noreply_recipient.checked = Number(person?.noreply_recipient) === 1;
                    syncNoreplyUi();
                }
                renderHeader(headEl, profile);
                renderAccessPane(accessPane, profile, rebuildTabs);
                renderActivityPane(activityPane, profile);
                if (!profile.can_deactivate && remove.isConnected) remove.remove();
                const currentKey = tabs.find(t => t.btn.classList.contains('is-active'))?.key || 'profile';
                tabs.length = 0;
                tabBar.replaceChildren();
                addTab('profile', 'Profil', profilePane);
                addTab('access', 'Tilgang og passord', accessPane);
                if (profile.viewer_is_supervisor) {
                    const count = Number(profile.activity_total || (profile.activity || []).length);
                    addTab('activity', 'Hendelser', activityPane, count > 0 ? String(count) : '');
                }
                const targetKey = tabs.some(t => t.key === currentKey) ? currentKey : 'profile';
                selectTab(targetKey);
            };
            host.append(tabBar, profilePane, accessPane, activityPane);
            rebuildTabs(profile);
        } else {
            host.append(profilePane);
        }

        async function persist(action) {
            if (pending) return;
            pending = true;
            form.querySelectorAll('button,input').forEach(el => { el.disabled = true; });
            status.textContent = 'Lagrer …';
            try {
                const payloadValues = {};
                for (const [key, input] of Object.entries(inputs)) {
                    if (input.type === 'checkbox') {
                        if (key === 'noreply_recipient' && profile && !profile.can_manage_noreply) continue;
                        payloadValues[key] = input.checked ? 1 : 0;
                    } else {
                        payloadValues[key] = input.value;
                    }
                }
                const state = await request({
                    action,
                    id: person?.id || '',
                    version: person?.version,
                    values: payloadValues
                });
                if (state.profile) {
                    profile = state.profile;
                    person = state.profile.staff;
                    if (inputs.noreply_recipient) {
                        inputs.noreply_recipient.checked = Number(person?.noreply_recipient) === 1;
                    }
                    renderHeader(headEl, profile);
                } else if (state.staff) {
                    person = state.staff.find(row => String(row.id) === String(state.id)) || person;
                }
                baseline = signature();
                if (action === 'create' && person) save.textContent = 'Lagre endringer';
                status.textContent = state.changed ? 'Lagret.' : 'Ingen endringer.';
                if (action === 'deactivate') remove.remove();
                document.dispatchEvent(new CustomEvent('portal:staff-updated'));
            } catch (error) {
                status.textContent = error.message;
            } finally {
                pending = false;
                form.querySelectorAll('button,input').forEach(el => { el.disabled = false; });
                syncNoreplyUi();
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
